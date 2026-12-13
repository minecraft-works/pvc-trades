/**
 * The shop data pipeline's settings for the Node scripts (the history
 * snapshot job, the price index and price graph investigations): read from
 * the app's own files in public/ and validated with its schemas, as the page
 * loads them. The pipeline and the valuation read no store, so this is all
 * the set-up they need.
 *
 * @module scripts/pipeline/pipeline-settings
 */
import { readFileSync } from 'node:fs';

import * as v from 'valibot';

import { AppConfigSchema } from '../../src/app-config.js';
import { MappingRuleSchema } from '../../src/data-loader/mapping-rules.js';
import type { PipelineSettings } from '../../src/data-loader/shop-worker-protocol.js';
import { setBlockConversionTable } from '../../src/valuation/block-conversion-table.js';
import { BlockConversionsSchema } from '../../src/valuation/block-conversions.js';

/**
 * Read a JSON file and validate it
 * @param file - Path of the file
 * @param schema - Schema it must match
 * @returns The validated content
 * @throws Error naming the file when it does not match
 */
function readJson<T>(file: string, schema: v.GenericSchema<unknown, T>): T {
    const parsed = v.safeParse(schema, JSON.parse(readFileSync(file, 'utf8')));
    if (!parsed.success) {
        throw new Error(`Invalid ${file}: ${v.summarize(parsed.issues)}`);
    }
    return parsed.output;
}

/**
 * Load the config, core currencies, block conversions and mapping rules, and
 * give this thread's item identity helpers the same block conversions
 * (src/valuation/block-conversion-table.ts)
 * @param directory - Folder of the files
 * @returns Settings for `processShopPayload()`, `buildValuation()` and the rest of the valuation
 * @throws Error when a file is missing or does not match its schema
 *
 * @example
 * const settings = loadPipelineSettings();
 * const processed = processShopPayload(payload, settings);
 */
export function loadPipelineSettings(directory = 'public'): PipelineSettings {
    const settings: PipelineSettings = {
        config: readJson(`${directory}/config.json`, AppConfigSchema),
        coreBlocks: readJson(`${directory}/core_currencies.json`, v.array(v.string())),
        blockConversions: readJson(`${directory}/block_conversions.json`, BlockConversionsSchema),
        rules: readJson(`${directory}/trade_conversions.json`, v.array(MappingRuleSchema)),
    };
    setBlockConversionTable(settings.blockConversions);
    return settings;
}
