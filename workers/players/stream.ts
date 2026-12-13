/**
 * `GET /stream`: the players as Server-Sent Events (ADR-027).
 *
 * @module workers/players/stream
 */

import { getSnapshot, type Snapshot, type WorkerContext } from './upstream.js';

/**
 * Headers of the stream: never cached, never transformed
 * @param cors - The Worker's CORS headers
 * @returns Headers
 */
function streamHeaders(cors: Readonly<Record<string, string>>): Record<string, string> {
    return {
        ...cors,
        'Content-Type': 'text/event-stream; charset=utf-8',
        // no-transform: proxies must not compress or buffer the stream
        'Cache-Control': 'no-store, no-transform',
    };
}

/** Where a stream gets its players, and what it answers with */
export interface StreamOptions {
    /** Upstream player list URL */
    readonly url: string;
    /** The Worker's CORS headers */
    readonly cors: Readonly<Record<string, string>>;
    /** Keeps the stream's work alive until it ends (absent in the dev server) */
    readonly context: WorkerContext | undefined;
}

/** Time between upstream checks of a stream */
export const STREAM_TICK_MS = 1000;
/** A stream that sent nothing for this long sends a `ping` event */
export const STREAM_PING_MS = 10_000;
/**
 * A stream ends after this long and the browser reconnects. Keeps one request
 * within the Free plan's 50 subrequests (one upstream check per tick at most).
 */
export const STREAM_MAX_MS = 30_000;
/** A stream ends after this many upstream failures in a row */
export const STREAM_MAX_FAILURES = 5;
/** Reconnect delay the stream asks the browser for */
const STREAM_RETRY_MS = 1000;

function sleep(ms: number): Promise<void> {
    return new Promise(resolve => { setTimeout(resolve, ms); });
}

async function trySnapshot(url: string, context: WorkerContext | undefined): Promise<Snapshot | undefined> {
    try {
        return await getSnapshot(url, context);
    } catch {
        return undefined;
    }
}

/** What a stream knows about its client */
interface StreamClient {
    /** Id of the snapshot the client already has, if any */
    lastEventId: string | undefined;
    /** Aborts when the client disconnects (`enable_request_signal`, compatibility date 2026-11-17) */
    signal: AbortSignal;
}

/**
 * Write events to a stream until it is {@link STREAM_MAX_MS} old, upstream
 * failed {@link STREAM_MAX_FAILURES} times in a row, or the client is gone
 * (its request's signal aborts, or the response body is cancelled, so writes fail).
 * @param writer - Writes to the response body
 * @param url - Upstream player list URL
 * @param client - The client's last event id and disconnect signal
 * @param context - Keeps upstream requests alive when the client goes away
 */
async function pumpStream(
    writer: WritableStreamDefaultWriter<Uint8Array>,
    url: string,
    client: StreamClient,
    context: WorkerContext | undefined,
): Promise<void> {
    const encoder = new TextEncoder();
    const send = (text: string) => writer.write(encoder.encode(text));
    const startedAt = Date.now();
    let sentId = client.lastEventId;
    let sentPlayersJson: string | undefined;
    let lastSentAt = Number.NEGATIVE_INFINITY;
    let failures = 0;
    // desiredSize is null once the response body was cancelled
    const isOpen = () => !client.signal.aborted && writer.desiredSize !== null;
    try {
        await send(`retry: ${String(STREAM_RETRY_MS)}\n\n`);
        while (failures < STREAM_MAX_FAILURES && Date.now() - startedAt < STREAM_MAX_MS && isOpen()) {
            const snapshot = await trySnapshot(url, context);
            failures = snapshot ? 0 : failures + 1;
            if (snapshot && snapshot.id !== sentId && snapshot.playersJson !== sentPlayersJson) {
                lastSentAt = Date.now();
                sentId = snapshot.id;
                sentPlayersJson = snapshot.playersJson;
                await send(`id: ${snapshot.id}\nevent: players\ndata: ${snapshot.data}\n\n`);
            }
            // A named event rather than a comment: EventSource hides comments, and the client watches for liveness
            if (Date.now() - lastSentAt >= STREAM_PING_MS) {
                lastSentAt = Date.now();
                await send(`event: ping\ndata: ${String(lastSentAt)}\n\n`);
            }
            await sleep(STREAM_TICK_MS);
        }
        await writer.close();
    } catch {
        // The client went away
    }
}

/**
 * Answer `/stream`: Server-Sent Events with the players
 * @param request - The request (its `Last-Event-ID` skips a snapshot the client has)
 * @param options - Upstream URL, CORS headers, and the context that keeps the stream's work alive until it ends (at most {@link STREAM_MAX_MS})
 * @returns Streaming response
 */
export function streamPlayers(request: Request, options: StreamOptions): Response {
    const headers = streamHeaders(options.cors);
    if (request.method === 'HEAD') {
        return new Response(undefined, { headers });
    }
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const client = { lastEventId: request.headers.get('Last-Event-ID') ?? undefined, signal: request.signal };
    const pump = pumpStream(writable.getWriter(), options.url, client, options.context);
    // Ends by itself: on its time limit, or at the next tick after the client went away
    options.context?.waitUntil(pump);
    return new Response(readable, { headers });
}
