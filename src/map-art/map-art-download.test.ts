import { describe, expect, it } from 'vitest';

import { downloadFilename } from './map-art-download.js';

describe('downloadFilename', () => {
    it('uses the picture name with a .png extension', () => {
        expect(downloadFilename({ name: 'Sunset', hash: 'abcdef123456' })).toBe('Sunset.png');
    });

    it('replaces disallowed filename characters and collapses spaces', () => {
        expect(downloadFilename({ name: '  foo/bar: "baz"? *qux*\n', hash: 'abcdef123456' })).toBe('foo bar baz qux.png');
    });

    it('does not double a .png extension', () => {
        expect(downloadFilename({ name: 'Sunset.PNG', hash: 'abcdef123456' })).toBe('Sunset.png');
    });

    it('trims leading and trailing dots and spaces', () => {
        expect(downloadFilename({ name: '...Sunset...', hash: 'abcdef123456' })).toBe('Sunset.png');
    });

    it('falls back to the hash prefix when unnamed or only punctuation', () => {
        expect(downloadFilename({ name: '', hash: 'abcdef123456' })).toBe('map-art-abcdef12.png');
        expect(downloadFilename({ name: '...///...', hash: 'abcdef123456' })).toBe('map-art-abcdef12.png');
        expect(downloadFilename({ name: '.png', hash: 'abcdef123456' })).toBe('map-art-abcdef12.png');
    });

    it('falls back to the hash prefix for Windows reserved device names', () => {
        expect(downloadFilename({ name: 'CON', hash: 'abcdef123456' })).toBe('map-art-abcdef12.png');
        expect(downloadFilename({ name: 'nul', hash: 'abcdef123456' })).toBe('map-art-abcdef12.png');
        expect(downloadFilename({ name: 'com1', hash: 'abcdef123456' })).toBe('map-art-abcdef12.png');
    });

    it('falls back to map-art.png when both name and hash are empty', () => {
        expect(downloadFilename({ name: '', hash: '' })).toBe('map-art.png');
    });

    it('truncates very long names without leaving trailing dots or spaces', () => {
        const longName = `${'a'.repeat(98)} . ${'b'.repeat(20)}`;
        const result = downloadFilename({ name: longName, hash: 'abcdef123456' });
        expect(result).toBe(`${'a'.repeat(98)}.png`);
    });
});
