import { describe, expect, it } from 'vitest';

import { readViewEntry } from '../views/views.js';
import { readViewerEntry, viewerEntryState } from './map-art-viewer-entry.js';

describe('the viewer\'s history entry', () => {
    it('keeps the entry it is made from, and gives back the picture and what ‹ › go through', () => {
        const fromMap = viewerEntryState({ viewBack: 'map', steps: 1 }, { picture: 'abc', show: 'placed' });
        expect(readViewEntry(fromMap)).toEqual({ viewBack: 'map', steps: 1 });
        expect(readViewerEntry(fromMap)).toEqual({ picture: 'abc', show: 'placed' });
        const fromRow = viewerEntryState(null, { picture: 'b', of: { hashes: ['a', 'b'], name: 'Garden' } });
        expect(readViewerEntry(fromRow)).toEqual({ picture: 'b', of: { hashes: ['a', 'b'], name: 'Garden' } });
    });

    it('replaces the viewer of the entry it is made from', () => {
        const first = viewerEntryState({ viewBack: 'trades' }, { picture: 'a' });
        expect(readViewerEntry(viewerEntryState(first, { picture: 'b' }))).toEqual({ picture: 'b' });
    });

    it('finds no viewer in an entry without one, or with one that is not a viewer\'s', () => {
        expect(readViewerEntry(null)).toBeUndefined();
        expect(readViewerEntry({ viewBack: 'map' })).toBeUndefined();
        expect(readViewerEntry({ artViewer: { picture: '' } })).toBeUndefined();
        expect(readViewerEntry({ artViewer: { picture: 'a', show: 'everything' } })).toBeUndefined();
        expect(readViewerEntry({ artViewer: 'a' })).toBeUndefined();
    });
});
