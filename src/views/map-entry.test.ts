import { describe, expect, it } from 'vitest';

import { mapEntryState, readMapEntry } from './map-entry.js';
import { readViewEntry } from './views.js';

describe('modal map entries', () => {
    const place = { x: 1, y: 64, z: -2, world: 'world', title: 'Sunset' };

    it('keep the entry they follow, and give back the map and the dialog it came from', () => {
        const state = mapEntryState({ viewBack: 'map-art', steps: 1 }, { place, dialog: 'map-art-dialog' });
        expect(readViewEntry(state)).toEqual({ viewBack: 'map-art', steps: 1 });
        expect(readMapEntry(state)).toEqual({ place, dialog: 'map-art-dialog' });
        expect(readMapEntry(mapEntryState(null, { place: { ...place, title: undefined }, dialog: undefined }))).toEqual({ place: { ...place, title: undefined }, dialog: undefined });
    });

    it('are nothing for an entry without a map, or with a broken one', () => {
        expect(readMapEntry({ viewBack: 'trades' })).toBeUndefined();
        expect(readMapEntry({ modalMap: { x: 1 } })).toBeUndefined();
        expect(readMapEntry(undefined)).toBeUndefined();
    });
});
