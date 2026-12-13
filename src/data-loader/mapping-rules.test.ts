import { readFile } from 'node:fs/promises';
import path from 'node:path';

import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { MappingRuleSchema } from './mapping-rules.js';

describe('MappingRuleSchema', () => {
    test('accepts every rule of public/trade_conversions.json', async () => {
        const raw = await readFile(path.resolve(__dirname, '..', '..', 'public', 'trade_conversions.json'), 'utf8');
        const result = v.safeParse(v.array(MappingRuleSchema), JSON.parse(raw));
        expect(result.success).toBe(true);
        expect(result.output).not.toEqual([]);
    });

    test('needs the item type and the custom name', () => {
        expect(v.safeParse(MappingRuleSchema, { item: 'BOOK', customName: 'CERTIFICATE' }).success).toBe(true);
        expect(v.safeParse(MappingRuleSchema, { item: 'BOOK' }).success).toBe(false);
    });
});
