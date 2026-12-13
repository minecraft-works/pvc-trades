import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { describe, expect, test } from 'vitest';

import { mapArtPieceKeyText } from './map-art-piece-key.js';

/**
 * An example of docs/
 * @param path - From docs/
 * @returns Its JSON
 */
function example(path: string): unknown {
    return JSON.parse(readFileSync(new URL(`../../docs/${path}`, import.meta.url), 'utf8'));
}

describe('mapArtPieceKeyText', () => {
    test('its size, then each frame as hash/quarter turns, or - for an empty one', () => {
        expect(mapArtPieceKeyText({ width: 2, height: 1, cells: [{ hash: 'ab', rotation: 3 }, null] })).toBe('2x1:ab/3,-');
        expect(mapArtPieceKeyText({ width: 1, height: 2, cells: [undefined, { hash: 'cd', rotation: 0 }] })).toBe('1x2:-,cd/0');
    });

    test('the example piece\'s text hashes to the key the index and POST /map-art/seen give it', () => {
        const piece = example('sync-protocol/examples/http-map-art-piece.json') as Parameters<typeof mapArtPieceKeyText>[0];
        const key = createHash('sha256').update(mapArtPieceKeyText(piece)).digest('hex');
        const seen = example('sync-protocol/examples/http-map-art-seen.json') as { pieces: { key: string }[] };
        const index = example('map-art/example-index.json') as { pieces: { key: string }[] };

        expect(seen.pieces.map(entry => entry.key)).toContain(key);
        expect(index.pieces.map(entry => entry.key)).toContain(key);
    });
});
