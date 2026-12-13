import { describe, expect, it } from 'vitest';

import { OBSOLETE_STORAGE_KEYS, STORAGE_KEYS } from '../constants/storage-keys.js';
import { removeObsoleteStorage } from './obsolete-storage.js';

/**
 * A storage holding some entries
 * @param entries - Initial key/value pairs
 * @returns The storage and its backing map
 */
function createStorage(entries: Record<string, string>): { storage: Pick<Storage, 'removeItem'>; data: Map<string, string> } {
    const data = new Map(Object.entries(entries));
    return { storage: { removeItem: (key) => { data.delete(key); } }, data };
}

describe('removeObsoleteStorage', () => {
    it('removes the snapshot keys and leaves everything else', () => {
        const kept = { [STORAGE_KEYS.CART]: '[]', [STORAGE_KEYS.FAVORITES]: '[]', unrelated: 'x' };
        const { storage, data } = createStorage({
            ...kept,
            ...Object.fromEntries(OBSOLETE_STORAGE_KEYS.map(key => [key, '{"snapshots":[]}'])),
        });

        removeObsoleteStorage(storage);

        expect(Object.fromEntries(data)).toEqual(kept);
    });

    it('does nothing when the keys are absent', () => {
        const { storage, data } = createStorage({ unrelated: 'x' });
        removeObsoleteStorage(storage);
        expect([...data.keys()]).toEqual(['unrelated']);
    });

    it('survives a storage that throws', () => {
        const storage = { removeItem: (): void => { throw new Error('denied'); } };
        expect(() => { removeObsoleteStorage(storage); }).not.toThrow();
    });
});
