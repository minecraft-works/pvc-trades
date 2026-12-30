/**
 * The Durable Object of one sync account (ADR-045): its SQLite data
 * (account-store.ts) and the WebSockets of its devices, accepted with the
 * Hibernation API so idle connections cost nothing. Only the sync Worker
 * (index.ts) reaches it; tests construct it with an in-memory runtime.
 *
 * @module workers/sync/sync-account
 */

import * as v from 'valibot';

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import { DeviceRegistrationSchema } from '../../src/contracts/sync-devices.js';
import type { DevicesChange, ServerMessage } from '../../src/contracts/sync-messages.js';
import { isAccountId, splitToken } from '../../src/contracts/sync-tokens.js';
import { error } from '../shared/http.js';
import { AccountStore } from './account-store.js';
import { DEVICE_ID_BYTES, randomBase64Url, SECRET_BYTES, sha256Hex } from './crypto.js';
import { emptyResponse, jsonResponse, readJson } from './http.js';
import { createWebSocketPair, type DurableObjectState, type HibernatingSocket, setAutoResponse } from './runtime.js';
import { CLOSE_CODES, type DeferredPresence, goneMessage, handleMessage, type SocketState } from './session.js';

/** Pings are answered by the runtime without waking the object */
const PING_MESSAGE = '{"type":"ping"}';
const PONG_MESSAGE = '{"type":"pong"}';

/** The alarm runs daily: prune deletions, delete the account when unused for a year */
const ALARM_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** A socket that hasn't sent `hello` after this long is closed when another socket connects */
const HELLO_TIMEOUT_MS = 30_000;

/** Most sockets of one account (each device has one or two) */
const MAX_SOCKETS = 30;

/** What a socket's attachment holds: its {@link SocketState}, when it connected, and any deferred presence */
interface Attachment extends SocketState {
    readonly opened: number;
    /** Serialized presence message held until the rate-limit interval elapses */
    readonly pendingPresence?: string;
    /** Player name of {@link pendingPresence} */
    readonly pendingPlayer?: string;
}

/**
 * Read a socket's attachment
 * @param socket - Socket
 * @returns Its state; a socket without one counts as just opened
 */
function readAttachment(socket: HibernatingSocket): Attachment {
    const value: unknown = socket.deserializeAttachment();
    if (typeof value !== 'object' || value === null) { return { opened: Date.now() }; }
    const deviceId: unknown = Reflect.get(value, 'deviceId');
    const lastPresence: unknown = Reflect.get(value, 'lastPresence');
    const presencePlayer: unknown = Reflect.get(value, 'presencePlayer');
    const opened: unknown = Reflect.get(value, 'opened');
    const pendingPresence: unknown = Reflect.get(value, 'pendingPresence');
    const pendingPlayer: unknown = Reflect.get(value, 'pendingPlayer');
    return {
        opened: typeof opened === 'number' ? opened : Date.now(),
        ...(typeof deviceId === 'string' && { deviceId }),
        ...(typeof lastPresence === 'number' && { lastPresence }),
        ...(typeof presencePlayer === 'string' && { presencePlayer }),
        ...(typeof pendingPresence === 'string' && { pendingPresence }),
        ...(typeof pendingPlayer === 'string' && { pendingPlayer }),
    };
}

/**
 * Send a serialized message, ignoring a socket that is closing
 * @param socket - Socket
 * @param text - Serialized JSON message
 */
function sendRaw(socket: HibernatingSocket, text: string): void {
    try {
        socket.send(text);
    } catch {
        // Closed meanwhile: its close handler tidies up
    }
}

/**
 * Send a message, ignoring a socket that is closing
 * @param socket - Socket
 * @param message - Message
 */
function send(socket: HibernatingSocket, message: ServerMessage): void {
    sendRaw(socket, JSON.stringify(message));
}

/**
 * Close a socket, ignoring one that is closed already
 * @param socket - Socket
 * @param code - Close code
 */
function close(socket: HibernatingSocket, code: number): void {
    try {
        socket.close(code);
    } catch {
        // Closed already
    }
}

/** One account's Durable Object */
export class SyncAccount {
    readonly #ctx: DurableObjectState;
    readonly #store: AccountStore;

    /**
     * Open the account's storage
     * @param state - The object's state
     * @param _env - The Worker's bindings (unused)
     */
    constructor(state: DurableObjectState, _env: unknown) {
        this.#ctx = state;
        // The tables are created when the account starts: a request for an unknown id stores nothing
        this.#store = new AccountStore({ sql: state.storage.sql, transaction: work => state.storage.transactionSync(work), now: () => Date.now() });
        setAutoResponse(state, PING_MESSAGE, PONG_MESSAGE);
    }

    /**
     * Handle a request from the Worker
     * @param request - `POST /init`, `POST /register`, `GET /ws`, or with the device's token `GET /auth`,
     * `GET /devices`, `DELETE /devices/<id>`, `DELETE /account`
     * @returns Response
     */
    async fetch(request: Request): Promise<Response> {
        const { pathname } = new URL(request.url);
        if (request.method === 'POST' && pathname === '/init') { return this.#init(request); }
        if (request.method === 'POST' && pathname === '/register') { return this.#register(request); }
        if (request.method === 'GET' && pathname === '/ws') { return this.#upgrade(request); }
        const deviceId = await this.#authenticate(request);
        if (deviceId === undefined) { return error(401, 'unauthorized'); }
        return this.#withDevice(request.method, pathname, deviceId);
    }

    /**
     * Take a device's WebSocket; it must send `hello` first
     * @param socket - Server end of the socket
     */
    acceptSocket(socket: HibernatingSocket): void {
        const now = Date.now();
        const sockets = this.#ctx.getWebSockets();
        const stale = sockets.filter(other => readAttachment(other).deviceId === undefined && now - readAttachment(other).opened > HELLO_TIMEOUT_MS);
        for (const silent of stale) { close(silent, CLOSE_CODES.TRY_AGAIN); }
        const open = sockets.filter(other => !stale.includes(other));
        if (open.length >= MAX_SOCKETS) {
            // Rather a socket that hasn't said hello; a device that is evicted reconnects later
            const byAge = open.toSorted((a, b) => readAttachment(a).opened - readAttachment(b).opened);
            const evicted = byAge.find(other => readAttachment(other).deviceId === undefined) ?? byAge[0];
            if (evicted) { close(evicted, CLOSE_CODES.TRY_AGAIN); }
        }
        this.#ctx.acceptWebSocket(socket);
        socket.serializeAttachment({ opened: now } satisfies Attachment);
    }

    /**
     * A message from a device (Hibernation API)
     * @param socket - Its socket
     * @param message - Text; binary messages are invalid
     */
    async webSocketMessage(socket: HibernatingSocket, message: string | ArrayBuffer): Promise<void> {
        const attachment = readAttachment(socket);
        const result = await handleMessage({
            store: this.#store,
            state: attachment,
            now: Date.now(),
            hash: sha256Hex,
            watchers: () => this.#authenticatedSockets(socket).length,
        }, typeof message === 'string' ? message : '');
        if (result.deferredPresence) {
            this.#deferPresence(socket, attachment, result.deferredPresence);
        } else if (result.state !== attachment) {
            const { deviceId, lastPresence, presencePlayer } = result.state;
            socket.serializeAttachment({
                opened: attachment.opened,
                ...(deviceId !== undefined && { deviceId }),
                ...(lastPresence !== undefined && { lastPresence }),
                ...(presencePlayer !== undefined && { presencePlayer }),
            } satisfies Attachment);
        }
        for (const reply of result.reply) { send(socket, reply); }
        for (const other of this.#authenticatedSockets(socket)) {
            for (const change of result.others) { send(other, change); }
        }
        if (result.joined) { this.#broadcastWatchers(); }
        if (result.close !== undefined) { close(socket, result.close); }
    }

    /**
     * A socket closed (Hibernation API): the others learn how many devices still listen
     * @param socket - The socket
     * @param code - Close code the device sent
     */
    webSocketClose(socket: HibernatingSocket, code: number): void {
        // 1005 (no code) and 1006 (dropped) may not be sent back
        close(socket, code === 1005 || code === 1006 ? 1000 : code);
        this.#sayGone(socket);
        this.#broadcastWatchers(socket);
    }

    /**
     * A socket failed (Hibernation API)
     * @param socket - The socket
     */
    webSocketError(socket: HibernatingSocket): void {
        this.#sayGone(socket);
        this.#broadcastWatchers(socket);
    }

    /** Daily: forget old deletions, and delete the account when nobody used it for a year */
    async alarm(): Promise<void> {
        if (this.#store.accountId() === undefined) { return; }
        this.#store.prune();
        if (this.#store.isExpired()) {
            await this.#deleteAccount();
            return;
        }
        await this.#ctx.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS);
    }

    #withDevice(method: string, pathname: string, deviceId: string): Response | Promise<Response> {
        if (method === 'GET' && pathname === '/auth') {
            return jsonResponse(200, { deviceId, kind: this.#store.devices().find(device => device.id === deviceId)?.kind ?? 'web' });
        }
        if (method === 'GET' && pathname === '/devices') { return jsonResponse(200, { devices: this.#store.devices(), self: deviceId }); }
        if (method === 'DELETE' && pathname.startsWith('/devices/')) {
            return this.#removeDevice(decodeURIComponent(pathname.slice('/devices/'.length)));
        }
        if (method === 'DELETE' && pathname === '/account') { return this.#deleteAccount(); }
        return error(404, 'not-found');
    }

    async #init(request: Request): Promise<Response> {
        const body = await readJson(request);
        const accountId: unknown = typeof body?.value === 'object' && body.value !== null ? Reflect.get(body.value, 'accountId') : undefined;
        if (typeof accountId !== 'string' || !isAccountId(accountId)) { return error(400, 'invalid'); }
        if (!this.#store.init(accountId)) { return error(409, 'exists'); }
        await this.#ctx.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS);
        const added = await this.#addDevice(body?.value);
        return added instanceof Response ? added : jsonResponse(201, added);
    }

    async #register(request: Request): Promise<Response> {
        if (this.#store.accountId() === undefined) { return error(404, 'unknown-account'); }
        const body = await readJson(request);
        const added = await this.#addDevice(body?.value);
        if (added instanceof Response) { return added; }
        // The only way into an existing account is a pairing code: the account's one code is used up
        this.#announceDevices({ type: 'devices', joined: added.deviceId });
        return jsonResponse(201, added);
    }

    async #addDevice(body: unknown): Promise<Response | { deviceId: string; secret: string }> {
        const parsed = v.safeParse(DeviceRegistrationSchema, body);
        if (!parsed.success) { return error(400, 'invalid'); }
        const id = randomBase64Url(DEVICE_ID_BYTES);
        const secret = randomBase64Url(SECRET_BYTES);
        const added = this.#store.addDevice({ id, hash: await sha256Hex(secret), name: parsed.output.name, kind: parsed.output.kind });
        return added ? { deviceId: id, secret } : error(409, 'limit');
    }

    #upgrade(request: Request): Response {
        if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') { return error(426, 'websocket-only'); }
        const pair = createWebSocketPair();
        if (!pair) { return error(500, 'no-websockets'); }
        if (this.#store.accountId() === undefined) {
            // Deleted (or never there): a failed handshake would only make the device retry
            pair.server.accept?.();
            send(pair.server, { type: 'revoked' });
            close(pair.server, CLOSE_CODES.REVOKED);
        } else {
            this.acceptSocket(pair.server);
        }
        const init: ResponseInit & { webSocket: unknown } = { status: 101, webSocket: pair.client };
        return new Response(undefined, init);
    }

    async #authenticate(request: Request): Promise<string | undefined> {
        const header = request.headers.get('Authorization') ?? '';
        const parts = splitToken(header.replace(/^Bearer /u, ''));
        if (!parts || parts.accountId !== this.#store.accountId()) { return undefined; }
        return this.#store.authenticate(await sha256Hex(parts.secret));
    }

    #removeDevice(id: string): Response {
        if (!this.#store.removeDevice(id)) { return error(404, 'unknown-device'); }
        const sockets = this.#ctx.getWebSockets().filter(socket => readAttachment(socket).deviceId === id);
        for (const socket of sockets) {
            send(socket, { type: 'revoked' });
            close(socket, CLOSE_CODES.REVOKED);
        }
        this.#broadcastWatchers(...sockets);
        this.#announceDevices({ type: 'devices', removed: id }, ...sockets);
        return emptyResponse(204);
    }

    async #deleteAccount(): Promise<Response> {
        for (const socket of this.#ctx.getWebSockets()) {
            send(socket, { type: 'revoked' });
            close(socket, CLOSE_CODES.REVOKED);
        }
        await this.#ctx.storage.deleteAlarm();
        await this.#ctx.storage.deleteAll();
        return emptyResponse(204);
    }

    /**
     * The authenticated sockets
     * @param except - Sockets to leave out
     * @returns Sockets
     */
    #authenticatedSockets(...except: readonly HibernatingSocket[]): HibernatingSocket[] {
        return this.#ctx.getWebSockets().filter(socket => !except.includes(socket) && readAttachment(socket).deviceId !== undefined);
    }

    /**
     * A closing socket's device sent a position its player is still at: tell
     * the others the player is gone, so their pages fall back to the map
     * server at once (once: the socket forgets its player)
     * @param socket - The closing socket
     */
    #sayGone(socket: HibernatingSocket): void {
        const { deviceId, presencePlayer, lastPresence, opened } = readAttachment(socket);
        if (deviceId === undefined || presencePlayer === undefined) { return; }
        try {
            socket.serializeAttachment({ deviceId, opened } satisfies Attachment);
        } catch {
            // Closed already: no later event reads it
        }
        const others = this.#authenticatedSockets(socket);
        // The device reconnected and its new socket reports since (or said gone itself): the old socket's close is late news
        const newer = others.map(other => readAttachment(other)).some(other => other.deviceId === deviceId
            && (other.presencePlayer !== undefined || (other.lastPresence ?? 0) > (lastPresence ?? 0)));
        if (newer) { return; }
        const gone = goneMessage(deviceId, presencePlayer, Date.now());
        for (const other of others) { send(other, gone); }
    }

    /**
     * Hold a throttled presence on the socket's attachment until the interval
     * elapses, replacing any earlier held position
     * @param socket - Sending socket
     * @param attachment - Current socket attachment
     * @param deferred - Latest position and remaining delay
     */
    #deferPresence(socket: HibernatingSocket, attachment: Attachment, deferred: DeferredPresence): void {
        const hadPending = attachment.pendingPresence !== undefined;
        socket.serializeAttachment({
            ...attachment,
            pendingPresence: JSON.stringify(deferred.message),
            pendingPlayer: deferred.message.player,
        } satisfies Attachment);
        if (!hadPending) {
            setTimeout(() => { this.#flushPresence(socket); }, deferred.delayMs);
        }
    }

    /**
     * Send the held latest position for a socket once the interval elapsed
     * @param socket - Sending socket
     */
    #flushPresence(socket: HibernatingSocket): void {
        if (!this.#ctx.getWebSockets().includes(socket)) { return; }
        const { deviceId, lastPresence, pendingPresence, pendingPlayer, opened } = readAttachment(socket);
        if (deviceId === undefined || pendingPresence === undefined || pendingPlayer === undefined) { return; }
        const now = Date.now();
        if (lastPresence !== undefined && now - lastPresence < SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS) { return; }
        socket.serializeAttachment({ deviceId, opened, lastPresence: now, presencePlayer: pendingPlayer } satisfies Attachment);
        for (const other of this.#authenticatedSockets(socket)) { sendRaw(other, pendingPresence); }
    }

    /**
     * Tell every authenticated socket how many other devices listen
     * @param except - Sockets that are closing
     */
    #broadcastWatchers(...except: readonly HibernatingSocket[]): void {
        const sockets = this.#authenticatedSockets(...except);
        for (const socket of sockets) { send(socket, { type: 'watchers', count: sockets.length - 1 }); }
    }

    /**
     * Tell every authenticated socket that the account's devices changed
     * (ADR-068): an outgoing message within the request that changed them,
     * so no Durable Object request of its own
     * @param change - What changed
     * @param except - Sockets that are closing
     */
    #announceDevices(change: DevicesChange, ...except: readonly HibernatingSocket[]): void {
        for (const socket of this.#authenticatedSockets(...except)) { send(socket, change); }
    }
}
