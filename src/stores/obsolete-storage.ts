/**
 * Cleanup of localStorage keys that removed features left behind: the daily
 * deals dashboard kept up to a few MB of trade snapshots (ADR-034).
 *
 * @module stores/obsolete-storage
 */

import { OBSOLETE_STORAGE_KEYS } from '../constants/storage-keys.js';

/**
 * Delete the keys of removed features; safe to run on every load
 * @param storage - The storage to clean, localStorage by default
 */
export function removeObsoleteStorage(storage: Pick<Storage, 'removeItem'> = localStorage): void {
    for (const key of OBSOLETE_STORAGE_KEYS) {
        try {
            storage.removeItem(key);
        } catch {
            // Storage unavailable: nothing to clean
            return;
        }
    }
}
