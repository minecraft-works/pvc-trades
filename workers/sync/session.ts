/**
 * What one WebSocket message does (ADR-045, docs/sync-protocol.md), apart
 * from the sockets themselves: the answer, what the other devices are sent,
 * the socket's new state and whether it closes. The account's Durable Object
 * (sync-account.ts) sends the result; the E2E fake server reuses it.
 *
 * @module workers/sync/session
 */

import * as v from 'valibot';

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import { type ClientMessage, ClientMessageSchema, type ServerMessage } from '../../src/contracts/sync-messages.js';
import { splitToken } from '../../src/contracts/sync-tokens.js';
import type { AccountStore } from './account-store.js';

/** What a socket remembers across messages (its hibernation attachment) */
export interface SocketState {
    /** Set once `hello` authenticated the device */
    readonly deviceId?: string;
    /** When its last presence was passed on */
    readonly lastPresence?: number;
    /** The player of its last position passed on, until it said they are gone: when the socket closes, the others learn they are */
    readonly presencePlayer?: string;
}

/** WebSocket close codes the server uses */
export const CLOSE_CODES = {
    /** The token is wrong, or the first message wasn't `hello` */
    UNAUTHORIZED: 4001,
    /** The device was removed, or the account deleted: the device forgets its token */
    REVOKED: 4003,
    /** The account has too many sockets, or this one never said hello: reconnect later */
    TRY_AGAIN: 4008,
} as const;

/** A position held until the rate-limit interval elapses */
export interface DeferredPresence {
    /** The formatted presence message to relay (its `at` is refreshed when sent) */
    readonly message: Extract<ServerMessage, { type: 'presence' }> & { readonly player: string };
    /** Milliseconds until the next presence may be sent */
    readonly delayMs: number;
}

/** What to do after a message */
export interface SessionResult {
    /** Sent to this socket */
    readonly reply: readonly ServerMessage[];
    /** Sent to the account's other authenticated sockets */
    readonly others: readonly ServerMessage[];
    /** The socket's state from now on */
    readonly state: SocketState;
    /** Close the socket with this code after replying */
    readonly close?: number;
    /** The device authenticated: the number of listening devices changed */
    readonly joined?: boolean;
    /** A throttled position to send once the interval elapses, replacing any earlier one */
    readonly deferredPresence?: DeferredPresence;
}

/** What handling a message needs */
export interface SessionContext {
    readonly store: AccountStore;
    readonly state: SocketState;
    readonly now: number;
    readonly hash: (secret: string) => Promise<string>;
    /** Authenticated sockets other than this one */
    readonly watchers: () => number;
}

/**
 * Read a message
 * @param text - Message text
 * @returns The message, or undefined when it isn't valid
 */
function parseMessage(text: string): ClientMessage | undefined {
    try {
        const parsed = v.safeParse(ClientMessageSchema, JSON.parse(text));
        return parsed.success ? parsed.output : undefined;
    } catch {
        return undefined;
    }
}

/**
 * A result that only answers this socket
 * @param state - The socket's state, unchanged
 * @param reply - Messages for it
 * @returns Result
 */
function answer(state: SocketState, ...reply: readonly ServerMessage[]): SessionResult {
    return { state, reply, others: [] };
}

/**
 * Authenticate a socket with `hello` and send it what it hasn't seen
 * @param context - Store, state and clock
 * @param message - The `hello` message
 * @returns Result
 */
async function hello(context: SessionContext, message: Extract<ClientMessage, { type: 'hello' }>): Promise<SessionResult> {
    const { store, state } = context;
    const parts = splitToken(message.token);
    const deviceId = parts && parts.accountId === store.accountId() ? store.authenticate(await context.hash(parts.secret)) : undefined;
    if (deviceId === undefined) {
        return { ...answer(state, { type: 'error', code: 'unauthorized' }), close: CLOSE_CODES.UNAUTHORIZED };
    }
    const { rev, full, entries } = store.changesSince(message.since);
    return {
        ...answer({ deviceId }, { deviceId, rev, full, type: 'welcome', entries: [...entries], applied: store.appliedIds(deviceId), watchers: context.watchers() }),
        joined: true,
    };
}

/**
 * Handle a message from an authenticated device
 * @param context - Store, state and clock
 * @param message - Message
 * @param deviceId - The device
 * @returns Result
 */
function handleAuthenticated(context: SessionContext, message: Exclude<ClientMessage, { type: 'hello' }>, deviceId: string): SessionResult {
    const { store, state, now } = context;
    switch (message.type) {
        case 'ops': {
            const result = store.apply(message.ops, { deviceId, id: message.id });
            if (!result.ok) { return answer(state, { type: 'error', code: result.code, id: message.id }); }
            const changes: ServerMessage[] = result.entries.length > 0 ? [{ type: 'changes', rev: result.rev, by: deviceId, entries: [...result.entries] }] : [];
            // After the ack, which makes the sender's own operations its known entries: what the server made of them
            const echo: ServerMessage[] = result.echo.length > 0 ? [{ type: 'changes', rev: result.rev, by: deviceId, entries: [...result.echo] }] : [];
            return { ...answer(state, { type: 'ack', id: message.id, rev: result.rev }, ...echo), others: changes };
        }
        case 'presence': { return presence(state, message, { deviceId, now }); }
        case 'ping': { return answer(state, { type: 'pong' }); }
    }
}

/**
 * Pass a position, or that the player is gone, on to the other devices: at
 * most one every PRESENCE_MIN_INTERVAL_MS (a faster position is deferred to
 * the end of the interval so a burst never loses the final position), and a
 * `gone` after a position always passes at once (it takes that position back,
 * and comes once)
 * @param state - The socket's state
 * @param message - The `presence`
 * @param from - The device, and the time
 * @param from.deviceId - The device
 * @param from.now - Current time (ms)
 * @returns Result
 */
function presence(state: SocketState, message: Extract<ClientMessage, { type: 'presence' }>, from: { deviceId: string; now: number }): SessionResult {
    const { deviceId, now } = from;
    const elapsed = state.lastPresence === undefined ? undefined : now - state.lastPresence;
    const throttled = elapsed !== undefined && elapsed < SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS;
    if ('gone' in message) {
        if (throttled && state.presencePlayer === undefined) { return answer(state); }
        return { reply: [], others: [goneMessage(deviceId, message.player, now)], state: { deviceId, lastPresence: now } };
    }
    const { player, x, y, z, world, yaw, travel, speed, look } = message;
    const passed: DeferredPresence['message'] = {
        deviceId, player, x, y, z, world, type: 'presence', at: now,
        ...(yaw !== undefined && { yaw }),
        ...(travel !== undefined && { travel }),
        // One decimal, as the protocol says
        ...(speed !== undefined && { speed: Math.round(speed * 10) / 10 }),
        ...(look !== undefined && { look }),
    };
    if (throttled) {
        return { state, reply: [], others: [], deferredPresence: { message: passed, delayMs: SYNC_LIMITS.PRESENCE_MIN_INTERVAL_MS - elapsed } };
    }
    return { reply: [], others: [passed], state: { ...state, lastPresence: now, presencePlayer: player } };
}

/**
 * What the other devices are told when a device's player is gone: it said so, or its socket closed
 * @param deviceId - The device
 * @param player - Its player
 * @param now - Current time (ms)
 * @returns A `gone` presence
 */
export function goneMessage(deviceId: string, player: string, now: number): ServerMessage {
    return { deviceId, player, type: 'presence', gone: true, at: now };
}

/**
 * Handle one message of a socket
 * @param context - Store, the socket's state, clock and hashing
 * @param text - The message
 * @returns What to send, the socket's new state and whether to close it
 */
export async function handleMessage(context: SessionContext, text: string): Promise<SessionResult> {
    const { state } = context;
    if (text.length > SYNC_LIMITS.MAX_MESSAGE_BYTES || new TextEncoder().encode(text).byteLength > SYNC_LIMITS.MAX_MESSAGE_BYTES) {
        return answer(state, { type: 'error', code: 'too-large' });
    }
    const message = parseMessage(text);
    if (!message) { return answer(state, { type: 'error', code: 'invalid' }); }
    if (message.type === 'hello') {
        if (state.deviceId !== undefined) { return answer(state, { type: 'error', code: 'invalid' }); }
        return hello(context, message);
    }
    if (state.deviceId === undefined) {
        return { ...answer(state, { type: 'error', code: 'hello-first' }), close: CLOSE_CODES.UNAUTHORIZED };
    }
    return handleAuthenticated(context, message, state.deviceId);
}
