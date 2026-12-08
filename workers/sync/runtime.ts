/**
 * The parts of the Cloudflare Durable Objects runtime the sync Worker uses,
 * declared here instead of depending on `@cloudflare/workers-types` (as the
 * other Workers do for D1 and Analytics Engine). Tests implement them over
 * Node's SQLite (tests/helpers/sync-worker-stub.ts).
 *
 * @module workers/sync/runtime
 */

/** A value SQLite returns */
export type SqlValue = string | number | ArrayBuffer | null;

/** The result of `sql.exec` */
export interface SqlCursor {
    readonly toArray: () => Record<string, SqlValue>[];
}

/** SQLite storage of a Durable Object (`ctx.storage.sql`) */
export interface SqlStorage {
    readonly exec: (query: string, ...bindings: readonly (string | number)[]) => SqlCursor;
}

/** A Durable Object's storage */
export interface DurableObjectStorage {
    readonly sql: SqlStorage;
    /** Run `work` in one transaction; a throw rolls it back */
    readonly transactionSync: <T>(work: () => T) => T;
    readonly setAlarm: (scheduledTime: number) => Promise<void>;
    readonly deleteAlarm: () => Promise<void>;
    /** Delete everything the object stored */
    readonly deleteAll: () => Promise<void>;
}

/** A server-side WebSocket accepted with the Hibernation API */
export interface HibernatingSocket {
    /** Accept without the Hibernation API (a socket answered and closed at once) */
    readonly accept?: () => void;
    readonly send: (message: string) => void;
    readonly close: (code?: number, reason?: string) => void;
    /** Keep a small value with the socket that survives hibernation */
    readonly serializeAttachment: (value: unknown) => void;
    readonly deserializeAttachment: () => unknown;
}

/** A Durable Object's state (`ctx`) */
export interface DurableObjectState {
    readonly storage: DurableObjectStorage;
    readonly acceptWebSocket: (socket: HibernatingSocket) => void;
    readonly getWebSockets: () => HibernatingSocket[];
}

/** A stub to send requests to one Durable Object */
export interface DurableObjectStub {
    readonly fetch: (request: Request) => Promise<Response>;
}

/** A Durable Object namespace binding */
export interface DurableObjectNamespace {
    readonly idFromName: (name: string) => unknown;
    readonly get: (id: unknown) => DurableObjectStub;
}

/** A rate limiting binding (`[[ratelimits]]`) */
export interface RateLimiter {
    readonly limit: (options: { key: string }) => Promise<{ success: boolean }>;
}

/**
 * Whether a value can serve as a hibernating socket
 * @param value - Value
 * @returns True when it has the socket's methods
 */
function isSocket(value: unknown): value is HibernatingSocket {
    return typeof value === 'object' && value !== null
        && typeof Reflect.get(value, 'send') === 'function'
        && typeof Reflect.get(value, 'close') === 'function'
        && typeof Reflect.get(value, 'serializeAttachment') === 'function';
}

/**
 * Create a WebSocket pair (`new WebSocketPair()`, which only Workers have)
 * @returns The client end (for the 101 response) and the server end, or undefined outside Workers
 */
export function createWebSocketPair(): { readonly client: unknown; readonly server: HibernatingSocket } | undefined {
    const Pair: unknown = Reflect.get(globalThis, 'WebSocketPair');
    if (typeof Pair !== 'function') { return undefined; }
    const pair: unknown = Reflect.construct(Pair, []);
    if (typeof pair !== 'object' || pair === null) { return undefined; }
    const client: unknown = Reflect.get(pair, 0);
    const server: unknown = Reflect.get(pair, 1);
    return isSocket(server) ? { client, server } : undefined;
}

/**
 * Answer pings on hibernated sockets without waking the object
 * (`ctx.setWebSocketAutoResponse`), when the runtime offers it
 * @param state - The object's state
 * @param request - Message text that is answered
 * @param response - The answer
 */
export function setAutoResponse(state: DurableObjectState, request: string, response: string): void {
    const Pair: unknown = Reflect.get(globalThis, 'WebSocketRequestResponsePair');
    const setter: unknown = Reflect.get(state, 'setWebSocketAutoResponse');
    if (typeof Pair !== 'function' || typeof setter !== 'function') { return; }
    Reflect.apply(setter, state, [Reflect.construct(Pair, [request, response])]);
}
