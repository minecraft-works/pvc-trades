import { describe, expect, test } from 'vitest';

import { loadPipelineSettings } from './pipeline-settings.js';

describe('loadPipelineSettings', () => {
    test('reads the app\'s settings', () => {
        const settings = loadPipelineSettings();

        expect(settings.config.analysis.minIndependentShops).toBeGreaterThan(0);
        expect(settings.coreBlocks).toContain('Diamond Block');
        expect(settings.blockConversions['diamond block']).toEqual({ base: 'diamond', multiplier: 9 });
        expect(settings.rules.length).toBeGreaterThan(0);
    });

    test('fails when a file is missing', () => {
        expect(() => loadPipelineSettings('scripts/pipeline')).toThrow(/config\.json/u);
    });
});
