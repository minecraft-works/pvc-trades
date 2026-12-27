import { describe, expect, it } from 'vitest';

import { mapEntryState, readMapEntry } from './map-entry.js';
import { readViewEntry } from './views.js';

describe('modal map entries', () => {
    const place = { x: 1, y: 64, z: -2, world: 'world', title: 'Sunset' };
    const other = { x: 9, y: 70, z: 3, world: 'the_nether', title: 'Sunset' };

    it('keep the entry they follow, and give back the map\'s places and the dialog it came from', () => {
        const state = mapEntryState({ viewBack: 'map-art', steps: 1 }, { places: [place, other], dialog: 'map-art-dialog' });
        expect(readViewEntry(state)).toEqual({ viewBack: 'map-art', steps: 1 });
        expect(readMapEntry(state)).toEqual({ places: [place, other], dialog: 'map-art-dialog' });
        expect(readMapEntry(mapEntryState(null, { places: [{ ...place, title: undefined }], dialog: undefined }))).toEqual({ places: [{ ...place, title: undefined }], dialog: undefined });
        const withTrade = { x: 1, y: 64, z: -2, world: 'world', title: undefined, tradeKey: 'trade-1' };
        expect(readMapEntry(mapEntryState(null, { places: [withTrade], dialog: undefined }))).toEqual({ places: [withTrade], dialog: undefined });
    });

    it('read an entry of one place, made before they held several', () => {
        expect(readMapEntry({ modalMap: place })).toEqual({ places: [place], dialog: undefined });
    });

    it('are nothing for an entry without a map, or with a broken one', () => {
        expect(readMapEntry({ viewBack: 'trades' })).toBeUndefined();
        expect(readMapEntry({ modalMap: { x: 1 } })).toBeUndefined();
        expect(readMapEntry({ modalMap: [] })).toBeUndefined();
        expect(readMapEntry(undefined)).toBeUndefined();
    });
});