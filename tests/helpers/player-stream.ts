/**
 * Reading the players Worker's Server-Sent Events in unit tests, as a browser would, and an
 * upstream player list that changes per request.
 * @module tests/helpers/player-stream
 */

import { vi } from 'vitest';

/** A valid player as the map server lists it */
export const VALID_PLAYER = { uuid: 'u-1', name: 'Steve', world: 'world', x: 10, y: 64, z: -20, yaw: 90 };

/** One Server-Sent Event as the stream wrote it */
export interface StreamEvent {
    retry?: string;
    id?: string;
    event?: string;
    data?: string;
}

/** Events read from a stream so far, and whether it has ended */
export interface StreamReading {
    readonly events: () => StreamEvent[];
    readonly ended: () => boolean;
    readonly reader: ReadableStreamDefaultReader<Uint8Array>;
}

function parseEvent(block: string): StreamEvent {
    return Object.fromEntries(block.split('\n').map(line => {
        const colon = line.indexOf(': ');
        return [line.slice(0, colon), line.slice(colon + 2)];
    }));
}

/**
 * Read a stream's events in the background, as a browser would
 * @param response - Stream response
 * @returns The events, filled as they arrive
 */
export function readStream(response: Response): StreamReading {
    const reader = (response.body ?? new ReadableStream<Uint8Array>()).getReader();
    const decoder = new TextDecoder();
    let events: StreamEvent[] = [];
    let buffer = '';
    let ended = false;
    void (async () => {
        for (;;) {
            const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
            if (done) { ended = true; return; }
            const blocks = (buffer + decoder.decode(value)).split('\n\n');
            buffer = blocks.at(-1) ?? '';
            for (const block of blocks.slice(0, -1)) { events = [...events, parseEvent(block)]; }
        }
    })();
    return { reader, events: () => events, ended: () => ended };
}

/**
 * Upstream answering with the given player lists in turn (the last one repeats)
 * @param lists - Player lists
 * @returns The stubbed fetch
 */
export function stubUpstream(...lists: unknown[][]) {
    let call = 0;
    const upstream = vi.fn(() => {
        const players = lists[Math.min(call++, lists.length - 1)];
        return Promise.resolve(Response.json({ players }));
    });
    vi.stubGlobal('fetch', upstream);
    return upstream;
}

/**
 * The events of one name
 * @param events - Events
 * @param name - Event name
 * @returns Those events
 */
export function named(events: StreamEvent[], name: string): StreamEvent[] {
    return events.filter(event => event.event === name);
}
