import { afterEach, describe, expect, test } from 'vitest';

import { DEFAULT_CONFIG } from '../app-config.js';
import { getBlockConversionTable } from '../valuation/block-conversion-table.js';
import { blockConversionsStore } from './block-conversions-store.js';
import { configStore } from './config-store.js';
import { coreBlocksStore } from './core-blocks-store.js';
import { getValuationSettings } from './valuation-settings.js';

const previous = { config: configStore.get(), coreBlocks: coreBlocksStore.get(), blockConversions: getBlockConversionTable() };

afterEach(() => {
    configStore.set(previous.config);
    coreBlocksStore.set(previous.coreBlocks);
    blockConversionsStore.set(previous.blockConversions);
});

describe('getValuationSettings', () => {
    test('gives the stores\' current values themselves, so settings compare part by part', () => {
        const config = { ...DEFAULT_CONFIG, dataUrl: 'https://example.com/data.json' };
        const coreBlocks = ['Diamond Block'];
        const blockConversions = { 'diamond block': { base: 'diamond', multiplier: 9 } };
        configStore.set(config);
        coreBlocksStore.set(coreBlocks);
        blockConversionsStore.set(blockConversions);

        const settings = getValuationSettings();

        expect(settings.config).toBe(config);
        expect(settings.coreBlocks).toBe(coreBlocks);
        expect(settings.blockConversions).toBe(blockConversions);
        expect(getValuationSettings().config).toBe(settings.config);
    });
});
