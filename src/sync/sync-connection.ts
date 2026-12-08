/**
 * The WebSocket to the account (ADR-045): `hello` with the token, messages
 * validated in and out, reconnecting with backoff, a ping that keeps proxies
 * from dropping an idle socket, and no socket while the page has been hidden
 * for a minute (it reconnects when shown, getting what it missed). A close
 * code of 4001 or 4003 means the device was removed: it does not reconnect.
 *
 * @module sync/sync-connection
 */

import * as v from 'valibot';

import { type ClientMessage, type ServerMessage, ServerMessageSchema, SYNC_PROTOCOL_VERSION } from './sync-protocol.js';

/** How the socket is doing */
export type SyncConnectionStatus = 'connecting' | 'online' | 'offline';

/** Reconnecting and keep-alive timings */
const TIMING = {
    FIRST_RETRY_MS: 1000,
    MAX_RETRY_MS: 60_000,
    /** Answered by the server's runtime without waking the account (`setWebSocketAutoResponse`) */
    PING_MS: 50_000,
    /** A page hidden this long closes its socket */
    HIDDEN_CLOSE_MS: 60_000,
} as const;

/** The server removed the device or refused its token */
const REVOKED_CODES: ReadonlySet<number> = new Set([4001, 4003]);

/** What the connection needs */
export interface SyncConnectionOptions {
    /** The Worker's URL (config `syncUrl`) */
    readonly baseUrl: string;
    readonly accountId: string;
    readonly token: string;
    /** The revision this device has seen, sent in `hello` */
    readonly since: () => number | undefined;
    readonly onMessage: (message: ServerMessage) => void;
    readonly onStatus: (status: SyncConnectionStatus) => void;
    /** The socket closed (it may reconnect) */
    readonly onClosed: () => void;
    /** The device was removed: the connection stopped for good */
    readonly onRevoked: () => void;
}

/** Public API */
export interface SyncConnection {
    /** Send a message; false when the socket is not open and welcomed */
    readonly send: (message: ClientMessage) => boolean;
    /** Close the socket and stop reconnecting */
    readonly stop: () => void;
}

/**
 * The WebSocket URL of an account
 * @param baseUrl - The Worker's URL
 * @param accountId - Account id
 * @returns `wss://â€¦/ws?a=<account id>`
 */
function socketUrl(baseUrl: string, accountId: string): string {
    const url = new URL('ws', baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
    url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
    url.searchParams.set('a', accountId);
    return url.href;
}

/**
 * Read a message from the server
 * @param data - Message data
 * @returns The message, or undefined when it isn't valid
 */
function readMessage(data: unknown): ServerMessage | undefined {
    if (typeof data !== 'string') { return undefined; }
    try {
        const parsed = v.safeParse(ServerMessageSchema, JSON.parse(data));
        return parsed.success ? parsed.output : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Open the connection
 * @param options - Account, token and callbacks
 * @returns Connection
 */
export function createSyncConnection(options: SyncConnectionOptions): SyncConnection {
    let socket: WebSocket | undefined;
    let welcomed = false;
    let stopped = false;
    let attempts = 0;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let pingTimer: ReturnType<typeof setInterval> | undefined;
    let hiddenTimer: ReturnType<typeof setTimeout> | undefined;

    function clearTimers(): void {
        clearTimeout(retryTimer);
        clearInterval(pingTimer);
        retryTimer = undefined;
        pingTimer = undefined;
    }

    function scheduleRetry(): void {
        if (stopped || document.visibilityState === 'hidden') { return; }
        const delay = Math.min(TIMING.MAX_RETRY_MS, TIMING.FIRST_RETRY_MS * 2 ** attempts) * (0.5 + Math.random() / 2);
        attempts += 1;
        retryTimer = setTimeout(open, delay);
    }

    function onMessage(event: MessageEvent): void {
        const message = readMessage(event.data);
        if (!message) { return; }
        if (message.type === 'welcome') {
            welcomed = true;
            attempts = 0;
            options.onStatus('online');
        }
        options.onMessage(message);
    }

    function onClose(closed: WebSocket, code: number): void {
        if (socket !== closed) { return; }
        socket = undefined;
        welcomed = false;
        clearTimers();
        options.onClosed();
        if (REVOKED_CODES.has(code)) {
            stopped = true;
            options.onRevoked();
            return;
        }
        if (stopped) { return; }
        options.onStatus('offline');
        scheduleRetry();
    }

    function open(): void {
        clearTimers();
        if (stopped || socket) { return; }
        options.onStatus('connecting');
        const opened = new WebSocket(socketUrl(options.baseUrl, options.accountId));
        socket = opened;
        opened.addEventListener('open', () => {
            const since = options.since();
            opened.send(JSON.stringify({ type: 'hello', v: SYNC_PROTOCOL_VERSION, token: options.token, ...(since !== undefined && { since }) } satisfies ClientMessage));
            pingTimer = setInterval(() => { opened.send('{"type":"ping"}'); }, TIMING.PING_MS);
        });
        opened.addEventListener('message', onMessage);
        opened.addEventListener('close', (event) => { onClose(opened, event.code); });
    }

    function close(): void {
        const closing = socket;
        if (!closing) { return; }
        closing.close(1000);
        onClose(closing, 1000);
    }

    function onVisibilityChange(): void {
        clearTimeout(hiddenTimer);
        if (document.visibilityState === 'hidden') {
            hiddenTimer = setTimeout(close, TIMING.HIDDEN_CLOSE_MS);
        } else if (!socket) {
            attempts = 0;
            open();
        }
    }

    function onOnline(): void {
        if (socket) { return; }
        attempts = 0;
        open();
    }

    document.addEventListener('visibilitychange', onVisibilityChange);
    globalThis.addEventListener('online', onOnline);
    open();

    return {
        send(message) {
            if (!socket || !welcomed || socket.readyState !== WebSocket.OPEN) { return false; }
            socket.send(JSON.stringify(message));
            return true;
        },
        stop() {
            stopped = true;
            clearTimeout(hiddenTimer);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            globalThis.removeEventListener('online', onOnline);
            close();
        },
    };
}
