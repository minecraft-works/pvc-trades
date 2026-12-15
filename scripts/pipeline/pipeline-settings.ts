/**
 * The shop data pipeline's settings for the Node scripts (the history
 * snapshot job, the price index and price graph investigations): read from
 * the app's own files in public/ and validated with its guards, as the page
 * loads them. The pipeline and the valuation read no store, so this is all
 * the set-up they need.
 *
 * @module scripts/pipeline/pipeline-settings
 */
import { readFileSync } from 'node:fs';

import { AppConfigGuard } from '../../src/app-config.js';
import { MappingRuleGuard } from '../../src/data-loader/mapping-rules.js';
import type { PipelineSettings } from '../../src/data-loader/shop-worker-protocol.js';
import * as g from '../../src/guards.js';
import { BlockConversionsGuard } from '../../src/valuation/block-conversions.js';

/**
 * Read a JSON file and validate it
 * @param file - Path of the file
 * @param guard - What it must contain
 * @returns The validated content
 * @throws Error naming the file when it does not match
 */
function readJson<T>(file: string, guard: g.Guard<T>): T {
    const content = g.validate(guard, JSON.parse(readFileSync(file, 'utf8')));
    if (content === undefined) {
        throw new Error(`Invalid ${file}: it does not match its guard`);
    }
    return content;
}

/**
 * Load the config, core currencies, block conversions and mapping rules
 * @param directory - Folder of the files
 * @returns Settings for `processShopPayload()`, `buildValuation()` and the rest of the valuation
 * @throws Error when a file is missing or does not match its guard
 *
 * @example
 * const settings = loadPipelineSettings();
 * const processed = processShopPayload(payload, settings);
 */
export function loadPipelineSettings(directory = 'public'): PipelineSettings {
    return {
        config: readJson(`${directory}/config.json`, AppConfigGuard),
        coreBlocks: readJson(`${directory}/core_currencies.json`, g.array(g.string)),
        blockConversions: readJson(`${directory}/block_conversions.json`, BlockConversionsGuard),
        rules: readJson(`${directory}/trade_conversions.json`, g.array(MappingRuleGuard)),
    };
}