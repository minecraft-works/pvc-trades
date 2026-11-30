/**
 * The service worker (ADR-026), built to `sw.js` by scripts/vite-plugin-pwa.ts
 * as a classic script. Precaches this version's app shell, answers only the
 * requests that {@link classifyRequest} allows, and switches versions only
 * when the page asks (the "Reload" prompt, src/pwa/register.ts).
 *
 * Type-checked with tsconfig.sw.json (WebWorker types), not the app's tsconfig.
 *
 * @module pwa/service-worker
 */

import { SERVICE_WORKER } from '../constants.js';
import { isRefresh, respondWithShops } from './sw-cache.js';
import { classifyRequest, notificationTarget, obsoleteCaches, pathInScope, shellCacheName } from './sw-routes.js';

declare const self: ServiceWorkerGlobalScope;
/** Files to precache, relative to the scope (set by the build) */
declare const __PRECACHE__: readonly string[];
/** Content hash of the build's files: names the shell cache (set by the build) */
declare const __SW_VERSION__: string;
/** `dataUrl` of config.json (set by the build) */
declare const __SHOPS_URL__: string;
/** Git short SHA of the app build (set by the build) */
declare const __BUILD_ID__: string;

const scope = self.registration.scope;
const precache = __PRECACHE__;
const shellCache = shellCacheName(__SW_VERSION__);
const routeContext = { scope, shopsUrl: __SHOPS_URL__, precache: new Set(precache) };

self.addEventListener('install', (event) => {
    // `reload`: the HTTP cache may still hold files of the previous version
    const requests = precache.map(path => new Request(new URL(path, scope), { cache: 'reload' }));
    event.waitUntil(caches.open(shellCache).then(cache => cache.addAll(requests)));
});

self.addEventListener('activate', (event) => {
    console.info(`Service worker ${__SW_VERSION__} (build ${__BUILD_ID__}) active`);
    event.waitUntil((async () => {
        const stale = obsoleteCaches(await caches.keys(), __SW_VERSION__);
        await Promise.all(stale.map(name => caches.delete(name)));
        // The first visit gets offline support without a reload
        await self.clients.claim();
    })());
});

self.addEventListener('message', (event) => {
    const data: unknown = event.data;
    if (typeof data === 'object' && data !== null && 'type' in data && data.type === 'SKIP_WAITING') {
        void self.skipWaiting();
    }
});

/**
 * Answer from this version's shell cache, or the network when it's missing
 * @param request - The request
 * @param path - Cache key relative to the scope
 * @returns Response
 */
async function fromShell(request: Request, path: string): Promise<Response> {
    const cached = await caches.match(new URL(path, scope).href, { cacheName: shellCache, ignoreSearch: true });
    return cached ?? fetch(request);
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    switch (classifyRequest(request, routeContext)) {
        case 'navigation': {
            event.respondWith(fromShell(request, 'index.html'));
            break;
        }
        case 'shell': {
            event.respondWith(fromShell(request, pathInScope(request.url, scope) ?? ''));
            break;
        }
        case 'shops': {
            event.respondWith(caches.open(SERVICE_WORKER.DATA_CACHE).then(cache => respondWithShops({
                refresh: isRefresh(request.cache),
                fetch: () => fetch(request),
                store: {
                    match: key => cache.match(key),
                    put: (key, response) => cache.put(key, response),
                },
                key: new URL(SERVICE_WORKER.DATA_CACHE_KEY, scope).href,
                now: () => Date.now(),
                timeoutMs: SERVICE_WORKER.DATA_NETWORK_TIMEOUT_MS,
                waitUntil: promise => { event.waitUntil(promise); },
            })));
            break;
        }
        case 'passthrough': {
            // No respondWith: the browser handles it as if there were no service worker
            break;
        }
    }
});

/**
 * Focus a window of the app and tell it to open `url`, or open a new one
 * @param url - Page of the app to show
 */
async function showPage(url: string): Promise<void> {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = windows.find(candidate => candidate.url.startsWith(scope));
    if (client) {
        await client.focus();
        client.postMessage({ type: 'open-search', url });
        return;
    }
    await self.clients.openWindow(url);
}

// Notifications (watchlist alerts) carry the page to open in `data.url`
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil(showPage(notificationTarget(event.notification.data, scope)));
});
