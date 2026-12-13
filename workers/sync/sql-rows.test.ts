import { describe, expect, test } from 'vitest';

import { toNumber, toText } from './sql-rows.js';

describe('SQLite columns', () => {
    test('a number column reads as a number; text that is one too; anything else is 0', () => {
        expect([toNumber(42), toNumber('7'), toNumber(null), toNumber(undefined), toNumber(new ArrayBuffer(1))]).toEqual([42, 7, 0, 0, 0]);
    });

    test('a text column reads as text; anything else is empty', () => {
        expect([toText('plan'), toText(3), toText(null), toText(undefined)]).toEqual(['plan', '', '', '']);
    });
});
