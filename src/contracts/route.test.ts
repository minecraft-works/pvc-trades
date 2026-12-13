import { readFileSync } from 'node:fs';

import { expect, test } from 'vitest';

import { ARRIVAL_DISTANCE, ARRIVAL_DWELL_MS } from './route.js';

/**
 * A document's text on one line, so a sentence broken over lines still matches
 * @param path - From docs/
 * @returns Its text, whitespace runs as one space
 */
function document_(path: string): string {
    return readFileSync(new URL(`../../docs/${path}`, import.meta.url), 'utf8').replaceAll(/\s+/gu, ' ');
}

test.each(['sync-protocol.md', 'adr/050-route-modes.md'])('%s tells the game mod when a stop is reached, as the code decides it', (path) => {
    const text = document_(path);

    expect(text).toMatch(new RegExp(`within ${String(ARRIVAL_DISTANCE)} blocks of (?:a stop|it) \\(horizontally and vertically[^)]*\\) for ${String(ARRIVAL_DWELL_MS / 1000)} seconds`, 'u'));
});
