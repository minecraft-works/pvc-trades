import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { describe, expect, test } from 'vitest';

import * as g from '../guards.js';
import { MappingRuleGuard } from './mapping-rules.js';

describe('MappingRuleGuard', () => {
    test('accepts every rule of public/trade_conversions.json', async () => {
        const raw = await readFile(path.resolve(__dirname, '..', '..', 'public', 'trade_conversions.json'), 'utf8');
        const rules = g.validate(g.array(MappingRuleGuard), JSON.parse(raw));
        expect(rules).toBeDefined();
        expect(rules).not.toEqual([]);
    });

    test('needs the item type and the custom name', () => {
        expect(g.validate(MappingRuleGuard, { item: 'BOOK', customName: 'CERTIFICATE' })).toEqual({ item: 'BOOK', customName: 'CERTIFICATE' });
        expect(g.validate(MappingRuleGuard, { item: 'BOOK' })).toBeUndefined();
    });
});
