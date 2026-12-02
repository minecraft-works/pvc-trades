/**
 * Price history snapshot (ADR-029), run hourly by
 * .github/workflows/history-snapshot.yml: fetch the shop data from the
 * configured `dataUrl`, compute the median unit price of every item per
 * currency with the app's own valuation code, and write the changed rows to
 * the `pvc-history` D1 database over the D1 HTTP API.
 *
 * Environment: CLOUDFLARE_ACCOUNT_ID, HISTORY_DATABASE_ID, HISTORY_D1_TOKEN.
 * `--dry-run` computes the market summary and writes nothing (no credentials needed).
 */
import { readFileSync } from 'node:fs';

import { z } from 'zod/mini';

import { HISTORY_MODEL_VERSION, HISTORY_SNAPSHOT } from '../src/constants';
import { processTrade } from '../src/library';
import { blockConversionsStore } from '../src/stores/block-conversions-store';
import { configStore } from '../src/stores/config-store';
import { coreBlocksStore } from '../src/stores/core-blocks-store';
import { AppConfigSchema, BlockConversionsSchema, MappingRuleSchema, ShopDataSchema } from '../src/types';
import { summarizeMarket } from '../src/valuation/market-summary';
import { createD1Client } from './history/d1-client';
import { missingTables, runSnapshot } from './history/snapshot-job';

const DEFAULT_MIN_ITEM_SHOPS = 2;

function readJson<T>(path: string, schema: z.ZodMiniType<T>): T {
    const parsed = schema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    if (!parsed.success) {
        throw new Error(`Invalid ${path}: ${parsed.error.message}`);
    }
    return parsed.data;
}

function requireEnvironment(name: string): string {
    const value = process.env[name];
    if (!value) {
        throw new Error(`${name} is not set`);
    }
    return value;
}

const config = readJson('public/config.json', AppConfigSchema);
const rules = readJson('public/trade_conversions.json', z.array(MappingRuleSchema));
configStore.set(config);
coreBlocksStore.set(readJson('public/core_currencies.json', z.array(z.string())));
blockConversionsStore.set(readJson('public/block_conversions.json', BlockConversionsSchema));

const response = await fetch(config.dataUrl);
if (!response.ok) {
    throw new Error(`${config.dataUrl} returned ${String(response.status)}`);
}
const shopData = ShopDataSchema.safeParse(await response.json());
if (!shopData.success) {
    throw new Error('Shop data does not match ShopDataSchema; nothing written');
}
const trades = shopData.data.data.flatMap(shop => shop.recipes.map(recipe => processTrade(recipe, shop, rules)));
const minShops = config.analysis.minIndependentShopsPerItem ?? DEFAULT_MIN_ITEM_SHOPS;

if (process.argv.includes('--dry-run')) {
    const rows = summarizeMarket(trades, { minShops, maxNameLength: HISTORY_SNAPSHOT.MAX_NAME_LENGTH });
    console.log(`Dry run: ${String(trades.length)} trades, ${String(rows.length)} pairs; nothing written`);
} else {
    const client = createD1Client({
        accountId: requireEnvironment('CLOUDFLARE_ACCOUNT_ID'),
        databaseId: requireEnvironment('HISTORY_DATABASE_ID'),
        token: requireEnvironment('HISTORY_D1_TOKEN'),
    });
    const missing = await missingTables(client);
    if (missing.length > 0) {
        // Secrets set before the first Worker deploy: not a failure, every hourly run would fail until then
        console.log(`::notice::The history database has no ${missing.join(', ')} table yet. Run the "Deploy Workers" workflow first (it applies the migrations); skipping.`);
    } else {
        const result = await runSnapshot({ client, trades, minShops, now: Date.now(), model: HISTORY_MODEL_VERSION });
        if (result.skipped) {
            // The schedule and a dispatch by the history Worker can both run in one hour (ADR-029)
            console.log(`Snapshot ${String(result.ts)} was already recorded this hour; nothing written`);
        } else {
            const kind = result.keyframe ? ' (keyframe)' : '';
            console.log(`Snapshot ${String(result.ts)}${kind}: ${String(result.pairs)} pairs, ${String(result.changed)} rows written`);
        }
    }
}
