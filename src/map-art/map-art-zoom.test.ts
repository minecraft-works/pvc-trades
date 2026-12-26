import { describe, expect, it } from 'vitest';

import { clampView, FITTED, MAX_PIXEL_SIZE, maxScale, pixelSize, zoomAt } from './map-art-zoom.js';

const fitted = { width: 800, height: 800 };

describe('maxScale', () => {
    it('lets a larger picture zoom in further', () => {
        expect(maxScale(800, 128 * 16)).toBeGreaterThan(maxScale(800, 128));
    });

    it('stops at a fixed size of a map pixel', () => {
        const limit = maxScale(800, 2048);
        expect(pixelSize({ scale: limit, x: 0, y: 0 }, 800, 2048)).toBeCloseTo(MAX_PIXEL_SIZE);
    });

    it('is never below the fitted size', () => {
        expect(maxScale(800, 10)).toBe(1);
        expect(maxScale(0, 128)).toBe(1);
    });
});

describe('clampView', () => {
    it('recentres a fitted picture', () => {
        expect(clampView({ scale: 1, x: 50, y: 20 }, fitted, 4)).toEqual(FITTED);
    });

    it('caps the scale', () => {
        expect(clampView({ scale: 9, x: 0, y: 0 }, fitted, 4).scale).toBe(4);
    });

    it('keeps the centre within half the picture', () => {
        expect(clampView({ scale: 2, x: 5000, y: -5000 }, fitted, 4)).toEqual({ scale: 2, x: 800, y: -800 });
    });
});

describe('zoomAt', () => {
    it('keeps the point under the pointer', () => {
        const at = { x: 100, y: -50 };
        const view = zoomAt(FITTED, 2, at, fitted, 8);
        // The picture's point under the pointer: (at - offset) / scale
        expect((at.x - view.x) / view.scale).toBeCloseTo(at.x);
        expect((at.y - view.y) / view.scale).toBeCloseTo(at.y);
    });

    it('returns to fitted when zoomed out', () => {
        const zoomed = zoomAt(FITTED, 2, { x: 100, y: 0 }, fitted, 8);
        expect(zoomAt(zoomed, 0.1, { x: 0, y: 0 }, fitted, 8)).toEqual(FITTED);
    });

    it('does not pass the limit', () => {
        expect(zoomAt({ scale: 3.9, x: 0, y: 0 }, 2, { x: 0, y: 0 }, fitted, 4).scale).toBe(4);
    });
});
