import { describe, expect, test } from 'vitest';

import { restrictMarkup } from './render.js';

describe('restrictMarkup', () => {
    test('keeps the plain elements Leaflet and the marker icons are made of', () => {
        expect(restrictMarkup('<span aria-hidden="true">+</span>')).toBe('<span aria-hidden="true">+</span>');
        expect(restrictMarkup('<div class="nav-marker nav-marker--completed">✓<span class="nether-indicator">🔥</span></div>'))
            .toBe('<div class="nav-marker nav-marker--completed">✓<span class="nether-indicator">🔥</span></div>');
        expect(restrictMarkup('<div class="nav-player-arrow" style="transform: rotate(-12.5deg)"></div>'))
            .toBe('<div class="nav-player-arrow" style="transform: rotate(-12.5deg)"></div>');
    });

    test('keeps character references and plain text', () => {
        expect(restrictMarkup('&#x2212;')).toBe('&#x2212;');
        expect(restrictMarkup('')).toBe('');
    });

    test('turns any other markup into text', () => {
        expect(restrictMarkup('<img src=x onerror="alert(1)">')).toBe('&lt;img src=x onerror="alert(1)"&gt;');
        expect(restrictMarkup('<span aria-hidden="true" onclick="x">+</span>')).toBe('&lt;span aria-hidden="true" onclick="x"&gt;+</span>');
        expect(restrictMarkup('<div class="a" style="background: url(x)">')).toBe('&lt;div class="a" style="background: url(x)"&gt;');
        expect(restrictMarkup('<div class="a"><script>alert(1)</script></div>')).toBe('<div class="a">&lt;script&gt;alert(1)&lt;/script&gt;</div>');
    });
});
