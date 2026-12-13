import { readFile } from 'node:fs/promises';
import path from 'node:path';

import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { BlockConversionsSchema } from './block-conversions.js';

describe('BlockConversionsSchema', () => {
    test('accepts public/block_conversions.json', async () => {
        const raw = await readFile(path.resolve(__dirname, '..', '..', 'public', 'block_conversions.json'), 'utf8');
        const result = v.safeParse(BlockConversionsSchema, JSON.parse(raw));
        expect(result.success).toBe(true);
        expect(result.output).toMatchObject({ 'quartz block': { base: 'nether quartz', multiplier: 4, reversible: false } });
    });

    test.each([
        ['no base', { 'iron block': { multiplier: 9 } }],
        ['a multiplier of 0', { 'iron block': { base: 'iron ingot', multiplier: 0 } }],
    ])('rejects a conversion with %s', (_case, conversions) => {
        expect(v.safeParse(BlockConversionsSchema, conversions).success).toBe(false);
    });
});
