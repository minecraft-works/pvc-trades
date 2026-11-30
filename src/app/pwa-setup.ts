/**
 * Progressive Web App setup (ADR-026): registers the service worker in
 * production builds after the first data load. The registration code is its
 * own chunk (src/pwa/register.ts).
 *
 * @module app/pwa-setup
 */

import { PWA } from '../constants.js';
import { showToast } from '../rendering/toast.js';

/**
 * Register the service worker. Does nothing on the dev server or in browsers
 * without service workers. Call it once the first data has loaded, so the
 * precache downloads don't compete with it.
 */
export function setupPwa(): void {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) { return; }
    import('../pwa/register.js')
        .then(module => module.registerServiceWorker({ showToast, updateCheckMs: PWA.UPDATE_CHECK_MS }))
        .catch(() => { /* the chunk failed to load (offline): the next visit registers */ });
}