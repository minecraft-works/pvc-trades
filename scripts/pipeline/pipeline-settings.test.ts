import { describe, expect, test } from 'vitest';

import { toBaseUnit } from '../../src/valuation/item-identity.js';
import { loadPipelineSettings } from './pipeline-settings.js';

describe('loadPipelineSettings', () => {
    test('reads the app\'s settings and gives the item identity their block conversions', () => {
        const settings = loadPipelineSettings();

        expect(settings.config.analysis.minIndependentShops).toBeGreaterThan(0);
        expect(settings.coreBlocks).toContain('Diamond Block');
        expect(settings.blockConversions['diamond block']).toEqual({ base: 'diamond', multiplier: 9 });
        expect(settings.rules.length).toBeGreaterThan(0);
        expect(toBaseUnit('Diamond block', 2)).toEqual({ name: 'Diamond', amount: 18 });
    });

    test('fails when a file is missing', () => {
        expect(() => loadPipelineSettings('scripts/pipeline')).toThrow(/config\.json/u);
    });
});
