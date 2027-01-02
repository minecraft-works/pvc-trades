/**
 * Cleanup of localStorage keys that removed features left behind: the daily
 * deals dashboard kept up to a few MB of trade snapshots (ADR-034).
 *
 * @module stores/obsolete-storage
 */

import { OBSOLETE_STORAGE_KEYS } from '../constants/storage-keys.js';

/**
 * Delete the keys of removed features; safe to run on every load, also where
 * the browser blocks the site's data (reading `localStorage` throws then)
 * @param getStorage - Gives the storage to clean, localStorage by default
 */
export function removeObsoleteStorage(getStorage: () => Pick<Storage, 'removeItem'> = () => localStorage): void {
    try {
        const storage = getStorage();
        for (const key of OBSOLETE_STORAGE_KEYS) { storage.removeItem(key); }
    } catch {
        // Storage unavailable: nothing to clean
    }
}
