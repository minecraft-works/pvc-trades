/**
 * The WebSocket to the account (ADR-045): `hello` with the token, messages
 * validated in and out, reconnecting with backoff, a ping that keeps proxies
 * from dropping an idle socket, and no socket while the page has been hidden
 * for a minute (it reconnects when shown, getting what it missed). A close
 * code of 4001 or 4003 means the device was removed: it does not reconnect.
 *
 * @module sync/sync-connection
 */

import { type ClientMessage, readServerMessage, type ServerMessage, SYNC_PROTOCOL_VERSION } from '../contracts/sync-messages.js';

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
 * @returns `wss://…/ws?a=<account id>`
 */
function socketUrl(baseUrl: string, accountId: string): string {
    const url = new URL('ws', baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
    url.protocol = url.protocol === 'http:' ? 'ws:' : 'wss:';
    url.searchParams.set('a', accountId);
    return url.href;
}

/** The socket to the account, opened again after a drop and while the page is shown */
class Connection implements SyncConnection {
    readonly #options: SyncConnectionOptions;
    #socket: WebSocket | undefined;
    #welcomed = false;
    #stopped = false;
    #attempts = 0;
    #retryTimer: ReturnType<typeof setTimeout> | undefined;
    #pingTimer: ReturnType<typeof setInterval> | undefined;
    #hiddenTimer: ReturnType<typeof setTimeout> | undefined;

    readonly #onVisibilityChange = (): void => {
        clearTimeout(this.#hiddenTimer);
        if (document.visibilityState === 'hidden') {
            this.#hiddenTimer = setTimeout(() => { this.#close(); }, TIMING.HIDDEN_CLOSE_MS);
        } else if (!this.#socket) {
            this.#attempts = 0;
            this.#open();
        }
    };

    readonly #onOnline = (): void => {
        if (this.#socket) { return; }
        this.#attempts = 0;
        this.#open();
    };

    /**
     * The browser lost its network: the socket may stay open for minutes
     * without a word (no close reaches it), so it is closed now, and the page
     * says it is offline; it opens again when the browser is back online
     */
    readonly #onOffline = (): void => { this.#close(); };

    /**
     * Open the connection
     * @param options - Account, token and callbacks
     */
    constructor(options: SyncConnectionOptions) {
        this.#options = options;
        document.addEventListener('visibilitychange', this.#onVisibilityChange);
        globalThis.addEventListener('online', this.#onOnline);
        globalThis.addEventListener('offline', this.#onOffline);
        this.#open();
    }

    send(message: ClientMessage): boolean {
        const socket = this.#socket;
        if (!socket || !this.#welcomed || socket.readyState !== WebSocket.OPEN) { return false; }
        socket.send(JSON.stringify(message));
        return true;
    }

    stop(): void {
        this.#stopped = true;
        clearTimeout(this.#hiddenTimer);
        document.removeEventListener('visibilitychange', this.#onVisibilityChange);
        globalThis.removeEventListener('online', this.#onOnline);
        globalThis.removeEventListener('offline', this.#onOffline);
        this.#close();
    }

    #clearTimers(): void {
        clearTimeout(this.#retryTimer);
        clearInterval(this.#pingTimer);
        this.#retryTimer = undefined;
        this.#pingTimer = undefined;
    }

    #scheduleRetry(): void {
        // Offline, a try can't succeed: the `online` event opens the socket
        if (this.#stopped || document.visibilityState === 'hidden' || !navigator.onLine) { return; }
        const delay = Math.min(TIMING.MAX_RETRY_MS, TIMING.FIRST_RETRY_MS * 2 ** this.#attempts) * (0.5 + Math.random() / 2);
        this.#attempts += 1;
        this.#retryTimer = setTimeout(() => { this.#open(); }, delay);
    }

    #onMessage(event: MessageEvent): void {
        const message = readServerMessage(event.data);
        if (!message) { return; }
        if (message.type === 'welcome') {
            this.#welcomed = true;
            this.#attempts = 0;
            this.#options.onStatus('online');
        }
        this.#options.onMessage(message);
    }

    #onClose(closed: WebSocket, code: number): void {
        if (this.#socket !== closed) { return; }
        this.#socket = undefined;
        this.#welcomed = false;
        this.#clearTimers();
        this.#options.onClosed();
        if (REVOKED_CODES.has(code)) {
            this.#stopped = true;
            this.#options.onRevoked();
            return;
        }
        if (this.#stopped) { return; }
        this.#options.onStatus('offline');
        this.#scheduleRetry();
    }

    #open(): void {
        this.#clearTimers();
        if (this.#stopped || this.#socket) { return; }
        const options = this.#options;
        options.onStatus('connecting');
        const opened = new WebSocket(socketUrl(options.baseUrl, options.accountId));
        this.#socket = opened;
        opened.addEventListener('open', () => {
            const since = options.since();
            opened.send(JSON.stringify({ type: 'hello', v: SYNC_PROTOCOL_VERSION, token: options.token, ...(since !== undefined && { since }) } satisfies ClientMessage));
            this.#pingTimer = setInterval(() => { opened.send('{"type":"ping"}'); }, TIMING.PING_MS);
        });
        opened.addEventListener('message', (event) => { this.#onMessage(event); });
        opened.addEventListener('close', (event) => { this.#onClose(opened, event.code); });
    }

    #close(): void {
        const closing = this.#socket;
        if (!closing) { return; }
        closing.close(1000);
        this.#onClose(closing, 1000);
    }
}

/**
 * Open the connection
 * @param options - Account, token and callbacks
 * @returns Connection
 */
export function createSyncConnection(options: SyncConnectionOptions): SyncConnection {
    return new Connection(options);
}
