import { describe, expect, it } from 'vitest';

import type { GalleryPicture } from './map-art-index.js';
import { findPhotoIndex, scrollDeltaToReveal } from './map-art-reveal.js';

function photo(hash: string, copies: readonly GalleryPicture[] = []): GalleryPicture {
    return {
        hash,
        name: hash,
        places: [],
        at: 100,
        first: 100,
        sales: [],
        ...(copies.length > 0 && { stack: { copies, byHand: false } }),
    };
}

describe('findPhotoIndex', () => {
    it('finds a photo directly by its hash or piece key', () => {
        const listed = [photo('a'), photo('b'), photo('c')];
        expect(findPhotoIndex(listed, 'b')).toBe(1);
    });

    it('finds a photo stacked as a copy behind its front photo', () => {
        const listed = [photo('a'), photo('front', [photo('copy-1'), photo('copy-2')]), photo('c')];
        expect(findPhotoIndex(listed, 'copy-2')).toBe(1);
    });

    it('returns -1 when the photo is not listed', () => {
        expect(findPhotoIndex([photo('a')], 'missing')).toBe(-1);
    });
});

describe('scrollDeltaToReveal', () => {
    const band = { top: 180, bottom: 670 };

    it('returns 0 when the item is already completely inside the clear band', () => {
        expect(scrollDeltaToReveal({ top: 200, bottom: 480 }, band)).toBe(0);
        expect(scrollDeltaToReveal({ top: 180, bottom: 670 }, band)).toBe(0);
    });

    it('centers the item in the clear band when clipped by the bottom Arrange bar', () => {
        // band center = 425; item center = 580 -> scroll down by 155
        expect(scrollDeltaToReveal({ top: 440, bottom: 720 }, band)).toBe(155);
    });

    it('centers the item in the clear band when above the top bars', () => {
        // band center = 425; item center = -200 -> scroll up by 625
        expect(scrollDeltaToReveal({ top: -350, bottom: -50 }, band)).toBe(-625);
    });

    it('aligns the item top with the band top when the item is taller than the band', () => {
        expect(scrollDeltaToReveal({ top: 220, bottom: 800 }, band)).toBe(40);
        expect(scrollDeltaToReveal({ top: 100, bottom: 700 }, band)).toBe(-80);
    });
});
