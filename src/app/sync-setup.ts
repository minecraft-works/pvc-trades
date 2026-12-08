/**
 * Device sync (ADR-045): only what must run at startup, kept small (ADR-021).
 * The Sync button appears once the config names a sync server; a paired
 * device resumes syncing after the first data load; a `#pair=<code>` link is
 * taken out of the address at once (so no history entry keeps it) and opens
 * the dialog to join. Everything else is one lazy chunk (`app/sync-lazy.ts`).
 *
 * @module app/sync-setup
 */

import { STORAGE_KEYS } from '../constants.js';
import { toastLoadFailure } from '../rendering/toast.js';
import { getConfig } from '../stores/index.js';
import type { App } from './app.js';
import { loadOnce } from './load-once.js';

const loadSync = loadOnce(() => import('./sync-lazy.js'));

const PAIR_PREFIX = '#pair=';

/** A code from a `#pair=` link, until the dialog shows it */
let pendingCode: string | undefined;

/**
 * Take a pairing link out of the address
 * @returns The code, or undefined when the address has none
 */
function takePairFragment(): string | undefined {
    const { hash, pathname, search } = globalThis.location;
    if (!hash.startsWith(PAIR_PREFIX)) { return undefined; }
    history.replaceState(history.state, '', pathname + search);
    return hash.slice(PAIR_PREFIX.length, PAIR_PREFIX.length + 20);
}

/**
 * Open the Sync dialog, with the code of a pairing link if one came
 * @param app - The app's handlers
 */
function openSync(app: App): void {
    const code = pendingCode;
    pendingCode = undefined;
    loadSync().then(({ getSyncService, openSyncDialog }) => { openSyncDialog(getSyncService(app), code); }).catch(toastLoadFailure('sync'));
}

/**
 * Take a pairing link out of the address and wire the Sync button. Must run
 * before the URL sync starts, like the share links (app/share-setup.ts).
 * @param app - The app's handlers
 */
export function setupSync(app: App): void {
    pendingCode = takePairFragment();
    globalThis.addEventListener('hashchange', () => {
        const code = takePairFragment();
        if (code === undefined) { return; }
        pendingCode = code;
        if (getConfig().syncUrl !== undefined) { openSync(app); }
    });
    document.querySelector('#open-sync')?.addEventListener('click', () => { openSync(app); });
}

/**
 * After the first data load: show the Sync button when a sync server is configured,
 * resume syncing on a paired device, and open a pairing link
 * @param app - The app's handlers
 */
export function startSync(app: App): void {
    if (getConfig().syncUrl === undefined) { return; }
    document.querySelector('#open-sync')?.classList.remove('hidden');
    if (pendingCode !== undefined) {
        openSync(app);
        return;
    }
    let paired = false;
    try {
        paired = localStorage.getItem(STORAGE_KEYS.SYNC_DEVICE) !== null;
    } catch {
        // Storage unavailable: not paired
    }
    if (paired) {
        loadSync().then(({ getSyncService }) => { getSyncService(app); }).catch((error: unknown) => {
            console.warn('Failed to load sync:', error);
        });
    }
}
