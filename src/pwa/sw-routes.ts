/**
 * Service worker routing (ADR-026): which requests the service worker
 * answers, and how. Allow-list only: the app shell, navigations to the app
 * and the shop data. Everything else (map tiles, players and their stream,
 * telemetry, price history, other sites, any non-GET) is passed through
 * untouched, so the service worker can never store or replay it.
 *
 * Pure, so it runs in the service worker and in unit tests alike.
 *
 * @module pwa/sw-routes
 */

import { SERVICE_WORKER } from '../constants/pwa.js';

/** How the service worker handles a request, see {@link classifyRequest} */
export type RequestRoute = 'navigation' | 'shell' | 'shops' | 'passthrough';

/** The parts of a `Request` the routing looks at */
export interface RouteRequest {
    readonly url: string;
    readonly method: string;
    readonly mode: string;
}

/** What the routing compares requests with */
export interface RouteContext {
    /** The registration scope, e.g. `https://minecraft-works.github.io/pvc-trades/` */
    readonly scope: string;
    /** `dataUrl` from config.json, the shops Worker */
    readonly shopsUrl: string;
    /** Precached files, relative to the scope (e.g. `index.html`, `assets/index-abc.js`) */
    readonly precache: ReadonlySet<string>;
}

/**
 * The URL without its query and fragment, or undefined if it isn't a URL
 * @param url - Absolute URL
 * @returns Origin plus path
 */
function withoutQuery(url: string): string | undefined {
    try {
        const parsed = new URL(url);
        return `${parsed.origin}${parsed.pathname}`;
    } catch {
        return undefined;
    }
}

/**
 * The path of a same-origin URL relative to the scope
 * @param url - Absolute request URL
 * @param scope - Registration scope
 * @returns Path below the scope ('' for the scope itself), or undefined when outside it
 */
export function pathInScope(url: string, scope: string): string | undefined {
    const target = new URL(url);
    const root = new URL(scope);
    if (target.origin !== root.origin || !target.pathname.startsWith(root.pathname)) { return undefined; }
    return target.pathname.slice(root.pathname.length);
}

/**
 * Whether a request asks for the shop data: the shops Worker (any query), or
 * `data.json` next to the app, which the app reads on localhost
 * @param url - Request URL
 * @param context - Scope and shops URL
 * @returns True for shop data
 */
function isShopData(url: string, context: RouteContext): boolean {
    const plain = withoutQuery(url);
    return plain !== undefined && (plain === withoutQuery(context.shopsUrl) || plain === `${withoutQuery(context.scope) ?? ''}data.json`);
}

/**
 * Decide how the service worker handles a request.
 * - `navigation`: opening the app (the scope or index.html, any query): cache first
 * - `shell`: a precached file of this version: cache first
 * - `shops`: the shop data: stored copy first on load, network first on refresh
 * - `passthrough`: everything else; the service worker doesn't answer it
 * @param request - URL, method and mode of the request
 * @param context - Scope, shops URL and precache list
 * @returns The route
 */
export function classifyRequest(request: RouteRequest, context: RouteContext): RequestRoute {
    if (request.method !== 'GET') { return 'passthrough'; }
    if (isShopData(request.url, context)) { return 'shops'; }
    const path = pathInScope(request.url, context.scope);
    if (path === undefined) { return 'passthrough'; }
    if (request.mode === 'navigate') {
        return path === '' || path === 'index.html' ? 'navigation' : 'passthrough';
    }
    return context.precache.has(path) ? 'shell' : 'passthrough';
}

/**
 * Cache name of the app shell of one version
 * @param version - Content hash of the build
 * @returns Cache name
 */
export function shellCacheName(version: string): string {
    return `${SERVICE_WORKER.SHELL_CACHE_PREFIX}${version}`;
}

/**
 * Caches to delete when a version activates: shells of other versions. The
 * shop data cache and caches of other apps on the origin stay.
 * @param names - All cache names of the origin
 * @param version - The activating version
 * @returns Names to delete
 */
export function obsoleteCaches(names: readonly string[], version: string): readonly string[] {
    const current = shellCacheName(version);
    return names.filter(name => name.startsWith(SERVICE_WORKER.SHELL_CACHE_PREFIX) && name !== current);
}

/**
 * Where a click on a notification leads: its `data.url` if that is a page of
 * this app, else the app itself. Notification data is not trusted to open
 * other sites.
 * @param data - The notification's `data`
 * @param scope - Registration scope
 * @returns Absolute URL under the scope
 */
export function notificationTarget(data: unknown, scope: string): string {
    const raw = typeof data === 'object' && data !== null && 'url' in data ? data.url : undefined;
    if (typeof raw !== 'string') { return scope; }
    try {
        const url = new URL(raw, scope);
        return pathInScope(url.href, scope) === undefined ? scope : url.href;
    } catch {
        return scope;
    }
}
