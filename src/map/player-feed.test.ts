import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { VisibilitySource } from '../polling/visibility-poller.js';
import { createPlayerFeed, type EventSourceLike, PLAYER_STREAM, type PlayerFeed } from './player-feed.js';
import type { Player } from './player-schema.js';

const STREAM_URL = 'https://players.test/stream';
const POLL_MS = 1000;

const ALICE: Player = { uuid: 'u-1', name: 'Alice', foreign: false, position: { x: 1, y: 64, z: 2 } };
const BOB: Player = { uuid: 'u-2', name: 'Bob', foreign: false, position: { x: 5, y: 64, z: 6 } };

/** EventSource stand-in the test drives */
class FakeEventSource implements EventSourceLike {
    readyState = 0;
    closed = false;
    private readonly listeners = new Map<string, ((event: Event) => void)[]>();

    readonly url: string;

    constructor(url: string) {
        this.url = url;
    }

    addEventListener(type: string, listener: (event: Event) => void): void {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }

    close(): void {
        this.closed = true;
        this.readyState = 2;
    }

    private dispatch(event: Event): void {
        for (const listener of this.listeners.get(event.type) ?? []) { listener(event); }
    }

    sendPlayers(players: Player[]): void {
        this.readyState = 1;
        this.dispatch(new MessageEvent('players', { data: JSON.stringify({ players, t: 1 }) }));
    }

    sendRaw(type: string, data: string): void {
        this.readyState = 1;
        this.dispatch(new MessageEvent(type, { data }));
    }

    /** The server refused the stream (404, wrong content type) */
    fail(): void {
        this.readyState = 2;
        this.dispatch(new Event('error'));
    }

    /** The connection ended; the browser reconnects by itself */
    drop(): void {
        this.readyState = 0;
        this.dispatch(new Event('error'));
    }
}

/**
 * Document stand-in whose visibility the test controls
 * @returns Fake document
 */
function createFakeDocument(): VisibilitySource & { setVisibility: (state: DocumentVisibilityState) => void } {
    const listeners = new Set<() => void>();
    let visibilityState: DocumentVisibilityState = 'visible';
    return {
        get visibilityState() { return visibilityState; },
        addEventListener: (_type, listener) => { listeners.add(listener); },
        removeEventListener: (_type, listener) => { listeners.delete(listener); },
        setVisibility(state) {
            visibilityState = state;
            for (const listener of listeners) { listener(); }
        },
    };
}

interface Harness {
    feed: PlayerFeed;
    sources: FakeEventSource[];
    fetchPlayers: ReturnType<typeof vi.fn<(signal: AbortSignal) => Promise<Player[]>>>;
    fakeDocument: ReturnType<typeof createFakeDocument>;
    latestSource: () => FakeEventSource;
}

function createHarness(options: { eventSource?: boolean } = {}): Harness {
    const sources: FakeEventSource[] = [];
    const fetchPlayers = vi.fn((_signal: AbortSignal) => Promise.resolve([BOB]));
    const fakeDocument = createFakeDocument();
    const feed = createPlayerFeed({
        fetchPlayers,
        streamUrl: STREAM_URL,
        pollIntervalMs: POLL_MS,
        document: fakeDocument,
        createEventSource: options.eventSource === false ? undefined : (url) => {
            const source = new FakeEventSource(url);
            sources.push(source);
            return source;
        },
    });
    return {
        feed,
        sources,
        fetchPlayers,
        fakeDocument,
        latestSource() {
            const source = sources.at(-1);
            if (!source) { throw new Error('No stream opened'); }
            return source;
        },
    };
}

describe('createPlayerFeed', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    test('streams players to every subscriber without polling', async () => {
        const { feed, sources, fetchPlayers, latestSource } = createHarness();
        const first = vi.fn();
        const second = vi.fn();
        feed.subscribe(first);
        feed.subscribe(second);

        latestSource().sendPlayers([ALICE]);
        await vi.advanceTimersByTimeAsync(PLAYER_STREAM.STALE_MS - 1);

        expect(sources).toHaveLength(1);
        expect(sources[0]?.url).toBe(STREAM_URL);
        expect(first).toHaveBeenCalledWith([ALICE]);
        expect(second).toHaveBeenCalledWith([ALICE]);
        expect(fetchPlayers).not.toHaveBeenCalled();
        expect(feed.mode()).toBe('stream');
    });

    test('a later subscriber gets the latest players at once', () => {
        const { feed, latestSource } = createHarness();
        feed.subscribe(vi.fn());
        latestSource().sendPlayers([ALICE]);

        const late = vi.fn();
        feed.subscribe(late);

        expect(late).toHaveBeenCalledWith([ALICE]);
    });

    test('ignores invalid event data but counts it as alive', async () => {
        const { feed, fetchPlayers, latestSource } = createHarness();
        const listener = vi.fn();
        feed.subscribe(listener);

        latestSource().sendRaw('players', '{"players":[{"name":1}]}');
        latestSource().sendRaw('players', 'not json');
        await vi.advanceTimersByTimeAsync(PLAYER_STREAM.FIRST_EVENT_MS * 2);

        expect(listener).not.toHaveBeenCalled();
        expect(fetchPlayers).not.toHaveBeenCalled();
    });

    test('falls back to polling when the server refuses the stream, and tries it again later', async () => {
        const { feed, sources, fetchPlayers, latestSource } = createHarness();
        const listener = vi.fn();
        feed.subscribe(listener);

        latestSource().fail();
        await vi.advanceTimersByTimeAsync(0);
        expect(feed.mode()).toBe('poll');
        expect(listener).toHaveBeenCalledWith([BOB]);
        await vi.advanceTimersByTimeAsync(3 * POLL_MS);
        expect(fetchPlayers).toHaveBeenCalledTimes(4);

        await vi.advanceTimersByTimeAsync(PLAYER_STREAM.RETRY_MS - 3 * POLL_MS);
        expect(sources).toHaveLength(2);
        latestSource().sendRaw('ping', '1');
        const polls = fetchPlayers.mock.calls.length;
        await vi.advanceTimersByTimeAsync(5 * POLL_MS);

        expect(fetchPlayers).toHaveBeenCalledTimes(polls);
        expect(feed.mode()).toBe('stream');
    });

    test('a dropped connection is left to the browser to reconnect', async () => {
        const { feed, fetchPlayers, latestSource } = createHarness();
        feed.subscribe(vi.fn());
        latestSource().sendPlayers([ALICE]);

        latestSource().drop();
        latestSource().sendRaw('ping', '1');
        await vi.advanceTimersByTimeAsync(PLAYER_STREAM.STALE_MS - 1);

        expect(fetchPlayers).not.toHaveBeenCalled();
        expect(feed.mode()).toBe('stream');
    });

    test('polls when no event arrives soon after opening', async () => {
        const { feed, fetchPlayers, latestSource } = createHarness();
        feed.subscribe(vi.fn());

        await vi.advanceTimersByTimeAsync(PLAYER_STREAM.FIRST_EVENT_MS - 1);
        expect(fetchPlayers).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);

        expect(fetchPlayers).toHaveBeenCalledTimes(1);
        expect(latestSource().closed).toBe(true);
    });

    test('polls when the stream goes quiet', async () => {
        const { feed, fetchPlayers, latestSource } = createHarness();
        feed.subscribe(vi.fn());
        latestSource().sendPlayers([ALICE]);

        await vi.advanceTimersByTimeAsync(PLAYER_STREAM.STALE_MS);

        expect(fetchPlayers).toHaveBeenCalledTimes(1);
        expect(feed.mode()).toBe('poll');
    });

    test('polls when the browser has no EventSource', async () => {
        const { feed, fetchPlayers } = createHarness({ eventSource: false });
        const listener = vi.fn();
        feed.subscribe(listener);

        await vi.advanceTimersByTimeAsync(2 * POLL_MS);

        expect(fetchPlayers).toHaveBeenCalledTimes(3);
        expect(listener).toHaveBeenLastCalledWith([BOB]);
    });

    test('closes the stream while hidden and opens a new one when shown', async () => {
        const { feed, sources, fetchPlayers, fakeDocument, latestSource } = createHarness();
        feed.subscribe(vi.fn());
        latestSource().sendPlayers([ALICE]);

        fakeDocument.setVisibility('hidden');
        expect(sources[0]?.closed).toBe(true);
        expect(feed.mode()).toBe('idle');
        await vi.advanceTimersByTimeAsync(PLAYER_STREAM.RETRY_MS);
        expect(sources).toHaveLength(1);
        expect(fetchPlayers).not.toHaveBeenCalled();

        fakeDocument.setVisibility('visible');
        expect(sources).toHaveLength(2);
        expect(latestSource().closed).toBe(false);
    });

    test('keeps polling after a recent fallback when shown again, and stops while hidden', async () => {
        const { feed, sources, fetchPlayers, fakeDocument, latestSource } = createHarness();
        feed.subscribe(vi.fn());
        latestSource().fail();
        await vi.advanceTimersByTimeAsync(0);

        fakeDocument.setVisibility('hidden');
        await vi.advanceTimersByTimeAsync(5 * POLL_MS);
        expect(fetchPlayers).toHaveBeenCalledTimes(1);

        fakeDocument.setVisibility('visible');
        await vi.advanceTimersByTimeAsync(0);
        expect(fetchPlayers).toHaveBeenCalledTimes(2);
        expect(sources).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(PLAYER_STREAM.RETRY_MS);
        expect(sources).toHaveLength(2);
    });

    test('does not deliver a poll that finishes after the feed stopped', async () => {
        const { feed, fetchPlayers } = createHarness({ eventSource: false });
        const gate = new EventTarget();
        fetchPlayers.mockImplementationOnce(() => new Promise(resolve => {
            gate.addEventListener('settle', () => { resolve([ALICE]); }, { once: true });
        }));
        const listener = vi.fn();
        const unsubscribe = feed.subscribe(listener);

        unsubscribe();
        gate.dispatchEvent(new Event('settle'));
        await vi.advanceTimersByTimeAsync(0);

        expect(listener).not.toHaveBeenCalled();
    });

    test('the last unsubscribe closes everything', async () => {
        const { feed, sources, fetchPlayers, latestSource } = createHarness();
        const unsubscribeFirst = feed.subscribe(vi.fn());
        const unsubscribeSecond = feed.subscribe(vi.fn());
        latestSource().fail();
        await vi.advanceTimersByTimeAsync(0);

        unsubscribeFirst();
        expect(feed.mode()).toBe('poll');
        unsubscribeSecond();
        unsubscribeSecond();
        const polls = fetchPlayers.mock.calls.length;
        await vi.advanceTimersByTimeAsync(PLAYER_STREAM.RETRY_MS * 2);

        expect(feed.mode()).toBe('idle');
        expect(fetchPlayers).toHaveBeenCalledTimes(polls);
        expect(sources).toHaveLength(1);
    });

    test('a listener that throws does not stop the others', () => {
        const { feed, latestSource } = createHarness();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const after = vi.fn();
        feed.subscribe(() => { throw new Error('boom'); });
        feed.subscribe(after);

        latestSource().sendPlayers([ALICE]);

        expect(after).toHaveBeenCalledWith([ALICE]);
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    test('starts only once the page is visible', () => {
        const { feed, sources, fakeDocument } = createHarness();
        fakeDocument.setVisibility('hidden');
        feed.subscribe(vi.fn());
        expect(sources).toHaveLength(0);

        fakeDocument.setVisibility('visible');
        expect(sources).toHaveLength(1);
    });
});
