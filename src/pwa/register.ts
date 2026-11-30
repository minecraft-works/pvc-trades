/**
 * Service worker registration (ADR-026), loaded on demand after the first
 * data load in production builds (src/app/pwa-setup.ts). Offers a reload
 * when a new version has been installed, and looks for one when the page
 * comes back after a while.
 *
 * @module pwa/register
 */

import type { ToastOptions } from '../rendering/toast-model.js';

/** Dependencies of {@link registerServiceWorker}, passed in so this chunk imports nothing from the app's */
export interface RegisterDeps {
    /** Shows the update prompt */
    readonly showToast: (options: ToastOptions) => void;
    /** Look for a new version when the page is shown and the last check is older than this */
    readonly updateCheckMs: number;
}

/** The part of the Trusted Types API used here (not in TypeScript's DOM typings) */
interface TrustedTypesApi {
    createPolicy: (name: string, rules: { createScriptURL: (value: string) => string }) => { createScriptURL: (value: string) => string };
}

/**
 * The service worker URL as the page's CSP (`require-trusted-types-for`)
 * accepts it: through the `service-worker` policy, which passes only this URL
 * @param url - Service worker script URL
 * @returns Trusted script URL, or the plain URL in browsers without Trusted Types
 */
function trustedScriptUrl(url: string): string {
    const { trustedTypes } = globalThis as { trustedTypes?: TrustedTypesApi };
    const policy = trustedTypes?.createPolicy('service-worker', {
        createScriptURL: (value) => {
            if (value !== url) { throw new TypeError(`Not the service worker: ${value}`); }
            return value;
        },
    });
    return policy ? policy.createScriptURL(url) : url;
}

/**
 * Register `sw.js` for the app's scope and wire the update prompt.
 * Failures are logged, never thrown: the app works without it.
 * @param deps - Toasts and the update check interval
 */
export async function registerServiceWorker(deps: RegisterDeps): Promise<void> {
    try {
        await register(deps);
    } catch (error) {
        console.warn('Service worker registration failed:', error);
    }
}

/**
 * See {@link registerServiceWorker}
 * @param deps - Toasts and the update check interval
 */
async function register(deps: RegisterDeps): Promise<void> {
    const container = navigator.serviceWorker;
    // A page that was already controlled reloads when another tab switches versions
    let reloadOnSwitch = container.controller !== null;
    const offered = new WeakSet<ServiceWorker>();

    const registration = await container.register(trustedScriptUrl(`${import.meta.env.BASE_URL}sw.js`), {
        scope: import.meta.env.BASE_URL,
        updateViaCache: 'none',
    });

    container.addEventListener('controllerchange', () => {
        if (!reloadOnSwitch) { return; }
        reloadOnSwitch = false;
        location.reload();
    });

    /**
     * Offer the waiting version once; it takes over when the user reloads
     * @param worker - The installed, waiting service worker
     */
    const offer = (worker: ServiceWorker): void => {
        // Without a controller this is the first install, not an update
        if (offered.has(worker) || !container.controller) { return; }
        offered.add(worker);
        deps.showToast({
            message: 'A new version is available',
            timeoutMs: 0,
            action: {
                label: 'Reload',
                run: () => {
                    reloadOnSwitch = true;
                    worker.postMessage({ type: 'SKIP_WAITING' });
                },
            },
        });
    };

    if (registration.waiting) { offer(registration.waiting); }
    registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        installing?.addEventListener('statechange', () => {
            if (installing.state === 'installed') { offer(installing); }
        });
    });

    let lastCheck = Date.now();
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible' || Date.now() - lastCheck < deps.updateCheckMs) { return; }
        lastCheck = Date.now();
        registration.update().catch(() => { /* offline: checked again next time */ });
    });
}
