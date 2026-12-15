import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, test } from 'vitest';

import { validate } from '../guards.js';
import { BlockConversionsGuard } from './block-conversions.js';

describe('BlockConversionsGuard', () => {
    test('accepts public/block_conversions.json', async () => {
        const raw = await readFile(path.resolve(__dirname, '..', '..', 'public', 'block_conversions.json'), 'utf8');
        expect(validate(BlockConversionsGuard, JSON.parse(raw))).toMatchObject({ 'quartz block': { base: 'nether quartz', multiplier: 4, reversible: false } });
    });

    test.each([
        ['no base', { 'iron block': { multiplier: 9 } }],
        ['a multiplier of 0', { 'iron block': { base: 'iron ingot', multiplier: 0 } }],
    ])('rejects a conversion with %s', (_case, conversions) => {
        expect(validate(BlockConversionsGuard, conversions)).toBeUndefined();
    });
});
