/**
 * Live player positions for the whole page, shared by the shop map and live
 * navigation (ADR-027).
 *
 * The feed listens to the players Worker's Server-Sent Events stream, and
 * falls back to polling the JSON endpoint when the stream does not work: the
 * browser has no `EventSource`, the server refuses the stream (404, wrong
 * type), or no event arrives in time (a proxy that buffers the stream, a dead
 * connection). It tries the stream again a minute later. While the page is
 * hidden the stream is closed and polling stops; both resume when it is shown.
 * Loaded on demand with the maps (see player-feed-loader.ts).
 *
 * @module map/player-feed
 */

import * as v from 'valibot';

import { createVisibilityPoller, type VisibilityPoller, type VisibilitySource } from '../polling/visibility-poller.js';
import { hasReportedPositions, onReportedPosition, withReportedPositions } from './player-presence.js';
import { type Player, PlayersDataSchema } from './player-schema.js';
import { fetchPlayers, PLAYER_FETCH_TIMEOUT_MS, PLAYERS_API_URL } from './players.js';

/** Timing of the stream watchdogs */
export const PLAYER_STREAM = {
    /** No event this soon after opening: the stream is blocked or buffered, poll instead */
    FIRST_EVENT_MS: 4000,
    /** No event for this long (the Worker pings every 10 s): the stream is dead, poll instead */
    STALE_MS: 25_000,
    /** After falling back to polling, try the stream again after this long */
    RETRY_MS: 60_000,
} as const;

/** `EventSource.CLOSED`: the browser gave up on the stream and will not reconnect */
const EVENT_SOURCE_CLOSED = 2;

/** The bits of `EventSource` the feed uses (a fake in tests) */
export interface EventSourceLike {
    readonly readyState: number;
    addEventListener: (type: string, listener: (event: Event) => void) => void;
    close: () => void;
}

/** Options for {@link createPlayerFeed} */
export interface PlayerFeedOptions {
    /** Server-Sent Events URL */
    readonly streamUrl: string;
    /** One poll of the JSON endpoint; an empty list on failure */
    readonly fetchPlayers: (signal: AbortSignal) => Promise<Player[]>;
    /** Time between polls while polling */
    readonly pollIntervalMs: number;
    /** Abort a poll that takes longer than this */
    readonly pollTimeoutMs?: number;
    /** Document whose visibility closes the feed (default: the page's `document`) */
    readonly document?: VisibilitySource;
    /** Opens the stream; undefined when the browser has no `EventSource` (the feed polls) */
    readonly createEventSource: ((url: string) => EventSourceLike) | undefined;
}

/** Receives every player list the feed gets */
export type PlayerListener = (players: Player[]) => void;

/** How the feed gets positions now */
export type PlayerFeedMode = 'idle' | 'stream' | 'poll';

/** Public API */
export interface PlayerFeed {
    /**
     * Receive player lists. The first subscriber starts the feed; a later one
     * gets the latest list at once. Returns the function that unsubscribes;
     * the last one to go stops the feed.
     */
    subscribe: (listener: PlayerListener) => () => void;
    /** Whether the feed is streaming, polling, or stopped (no subscribers, or hidden) */
    mode: () => PlayerFeedMode;
}

/**
 * The players of a `players` event, if its data is valid
 * @param data - Event data
 * @returns Players, or undefined when the data is not a player list
 */
function parsePlayers(data: unknown): Player[] | undefined {
    if (typeof data !== 'string') { return undefined; }
    try {
        const parsed = v.safeParse(PlayersDataSchema, JSON.parse(data));
        return parsed.success ? parsed.output.players : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Send the latest list, with the positions the game mod reports over it, to every listener
 * @param listeners - Subscribers
 * @param latest - The map server's latest list, if any
 */
function deliverPlayers(listeners: ReadonlySet<PlayerListener>, latest: Player[] | undefined): void {
    if (!latest && !hasReportedPositions()) { return; }
    const players = withReportedPositions(latest ?? []);
    for (const listener of listeners) {
        try {
            listener(players);
        } catch (error) {
            console.warn('Player feed listener failed:', error);
        }
    }
}

/** What an open stream tells the feed */
interface PlayerStreamHandlers {
    /** An event arrived: the stream works */
    readonly onAlive: () => void;
    readonly onPlayers: (players: Player[]) => void;
    /** It failed: blocked, buffered, dead or refused */
    readonly onFail: () => void;
}

/**
 * Listen to an opened stream, with a watchdog that reports it failed when no
 * event comes in time
 * @param source - The opened stream
 * @param handlers - What to tell the feed
 * @returns Closes the stream; its handlers are not called after that
 */
function watchPlayerStream(source: EventSourceLike, handlers: PlayerStreamHandlers): () => void {
    let open = true;
    let watchdog: ReturnType<typeof setTimeout> | undefined;
    const arm = (ms: number): void => {
        clearTimeout(watchdog);
        watchdog = setTimeout(handlers.onFail, ms);
    };
    const onEvent = (event: Event): void => {
        if (!open) { return; }
        arm(PLAYER_STREAM.STALE_MS);
        handlers.onAlive();
        if (event.type !== 'players' || !(event instanceof MessageEvent)) { return; }
        const players = parsePlayers(event.data);
        if (players) { handlers.onPlayers(players); }
    };
    source.addEventListener('players', onEvent);
    source.addEventListener('ping', onEvent);
    source.addEventListener('error', () => {
        // While CONNECTING the browser reconnects by itself (the Worker ends each stream after 30 s);
        // CLOSED means the server refused the stream
        if (open && source.readyState === EVENT_SOURCE_CLOSED) { handlers.onFail(); }
    });
    arm(PLAYER_STREAM.FIRST_EVENT_MS);
    return () => {
        open = false;
        clearTimeout(watchdog);
        source.close();
    };
}

/**
 * Poll the JSON endpoint now and then every interval while the page is visible
 * @param options - The feed's options
 * @param visibility - Document whose visibility pauses polling
 * @param emit - Receives each list, unless polling stopped while it was fetched
 * @returns The poller, started
 */
function pollPlayers(options: PlayerFeedOptions, visibility: VisibilitySource, emit: (players: Player[]) => void): VisibilityPoller {
    const poller = createVisibilityPoller({
        document: visibility,
        intervalMs: options.pollIntervalMs,
        ...(options.pollTimeoutMs !== undefined && { timeoutMs: options.pollTimeoutMs }),
        run: async signal => {
            const players = await options.fetchPlayers(signal);
            // Stopped (stream back, page hidden, unsubscribed) while the request was in flight
            if (!signal.aborted) { emit(players); }
        },
    });
    void poller.pollNow();
    poller.start();
    return poller;
}

/** How the feed gets player lists: the stream, with polling as its fallback */
interface PlayerTransport {
    /** Open the stream, or poll while the stream recently failed */
    connect: () => void;
    /** Close the stream and stop polling and retrying */
    disconnect: () => void;
    mode: () => PlayerFeedMode;
}

/**
 * Create the stream and its polling fallback
 * @param options - The feed's options
 * @param visibility - Document whose visibility pauses polling
 * @param emit - Receives every list
 * @returns Transport, idle until connected
 */
function createPlayerTransport(options: PlayerFeedOptions, visibility: VisibilitySource, emit: (players: Player[]) => void): PlayerTransport {
    const { createEventSource } = options;
    let closeStream: (() => void) | undefined;
    let poller: VisibilityPoller | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    /** The stream failed: poll instead until this time (ms since the epoch) */
    let pollUntil = 0;

    const startPolling = (): void => { poller ??= pollPlayers(options, visibility, emit); };
    const stopPolling = (): void => {
        poller?.stop();
        poller = undefined;
    };
    const close = (): void => {
        closeStream?.();
        closeStream = undefined;
    };
    const retryStreamIn = (ms: number): void => {
        clearTimeout(retry);
        retry = setTimeout(() => {
            retry = undefined;
            openStream();
        }, ms);
    };
    const fallBack = (): void => {
        close();
        pollUntil = Date.now() + PLAYER_STREAM.RETRY_MS;
        startPolling();
        retryStreamIn(PLAYER_STREAM.RETRY_MS);
    };
    function openStream(): void {
        if (!createEventSource) {
            startPolling();
            return;
        }
        close();
        // The stream works: polling (a fallback still running) is not needed
        closeStream = watchPlayerStream(createEventSource(options.streamUrl), { onAlive: stopPolling, onPlayers: emit, onFail: fallBack });
    }

    return {
        connect() {
            const wait = pollUntil - Date.now();
            if (wait > 0 && createEventSource) {
                startPolling();
                retryStreamIn(wait);
            } else {
                openStream();
            }
        },
        disconnect() {
            close();
            stopPolling();
            clearTimeout(retry);
            retry = undefined;
        },
        mode() {
            if (poller) { return 'poll'; }
            return closeStream ? 'stream' : 'idle';
        },
    };
}

/**
 * Create a player feed.
 * @param options - Stream URL, polling fallback, document and EventSource factory
 * @returns Feed, idle until the first subscriber
 */
export function createPlayerFeed(options: PlayerFeedOptions): PlayerFeed {
    const visibility = options.document ?? document;
    const listeners = new Set<PlayerListener>();
    /** The latest list from the map server (positions the game mod reports go over it when delivered) */
    let latest: Player[] | undefined;
    let stopReported: (() => void) | undefined;
    const deliver = (): void => { deliverPlayers(listeners, latest); };
    const transport = createPlayerTransport(options, visibility, (players) => {
        latest = players;
        deliver();
    });

    function disconnect(): void {
        transport.disconnect();
        // Positions from before a pause are stale
        latest = undefined;
    }

    function onVisibilityChange(): void {
        if (visibility.visibilityState === 'hidden') {
            disconnect();
        } else if (transport.mode() === 'idle') {
            transport.connect();
        }
    }

    return {
        subscribe(listener) {
            listeners.add(listener);
            if (listeners.size === 1) {
                visibility.addEventListener('visibilitychange', onVisibilityChange);
                stopReported = onReportedPosition(deliver);
                if (visibility.visibilityState !== 'hidden') { transport.connect(); }
            } else if (latest) {
                listener(withReportedPositions(latest));
            }
            return () => {
                if (!listeners.delete(listener) || listeners.size > 0) { return; }
                visibility.removeEventListener('visibilitychange', onVisibilityChange);
                stopReported?.();
                stopReported = undefined;
                disconnect();
            };
        },
        mode: () => transport.mode(),
    };
}

let shared: PlayerFeed | undefined;

/**
 * The page's feed, created on the first call: the players Worker's stream,
 * with polling as the fallback.
 * @param pollIntervalMs - Time between polls while polling (`squaremap.playerRefreshMs`)
 * @returns Feed
 */
export function getSharedPlayerFeed(pollIntervalMs: number): PlayerFeed {
    shared ??= createPlayerFeed({
        fetchPlayers,
        pollIntervalMs,
        streamUrl: `${PLAYERS_API_URL}/stream`,
        pollTimeoutMs: PLAYER_FETCH_TIMEOUT_MS,
        createEventSource: typeof EventSource === 'undefined' ? undefined : url => new EventSource(url),
    });
    return shared;
}
