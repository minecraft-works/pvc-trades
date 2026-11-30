import { describe, expect, test } from 'vitest';

import { buildIdFromUrl } from './build-id.js';

describe('buildIdFromUrl', () => {
    test('takes the content hash from the name of the main chunk', () => {
        expect(buildIdFromUrl('https://example.github.io/pvc-trades/assets/index-DfKx3_aB.js')).toBe('DfKx3_aB');
        expect(buildIdFromUrl('http://localhost:4173/pvc-trades/assets/index-a-b_CdE9.js')).toBe('a-b_CdE9');
    });

    test('ignores a query and fragment', () => {
        expect(buildIdFromUrl('https://example.test/pvc-trades/assets/index-DfKx3_aB.js?v=1#x')).toBe('DfKx3_aB');
    });

    test.each([
        ['a source module on the dev server', 'http://localhost:5173/pvc-trades/src/app/telemetry-setup.ts'],
        ['a file URL under test', 'file:///C:/repo/src/app/telemetry-setup.ts'],
        ['a chunk without a hash', 'https://example.test/assets/index.js'],
        ['text that is not a URL', 'not a url'],
    ])('is "dev" for %s', (_name, url) => {
        expect(buildIdFromUrl(url)).toBe('dev');
    });
});
