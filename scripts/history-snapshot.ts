/**
 * Price history snapshot (ADR-029), run hourly by
 * .github/workflows/history-snapshot.yml: fetch the shop data from the
 * configured `dataUrl`, compute the median unit price of every item per
 * currency with the app's own valuation code, and write the changed rows to
 * the `pvc-history` D1 database over the D1 HTTP API. Also records the trades
 * that appeared or went, keyed like the app's rows (ADR-034), the shop
 * deals for the game mod (ADR-046), and the colour signatures of new map art
 * pictures (ADR-049 section 14).
 *
 * Environment: CLOUDFLARE_ACCOUNT_ID, HISTORY_DATABASE_ID, HISTORY_D1_TOKEN.
 * `--dry-run` computes the market summary and writes nothing (no credentials needed).
 */
import { readFileSync } from 'node:fs';

import * as v from 'valibot';

import { HISTORY_MODEL_VERSION, HISTORY_SNAPSHOT } from '../src/constants';
import { processShopPayload } from '../src/data-loader/shop-pipeline';
import { blockConversionsStore } from '../src/stores/block-conversions-store';
import { configStore } from '../src/stores/config-store';
import { coreBlocksStore } from '../src/stores/core-blocks-store';
import { AppConfigSchema, BlockConversionsSchema, MappingRuleSchema } from '../src/types';
import { summarizeMarket } from '../src/valuation/market-summary';
import { fetchBoundedText } from './history/bounded-fetch';
import { createD1Client, type D1Client } from './history/d1-client';
import { canSignMapPictures, signMapPictures } from './history/map-signatures';
import { buildShopDeals, SHOP_DEALS_TABLE } from './history/shop-deals';
import { missingTables, runSnapshot, type SnapshotResult } from './history/snapshot-job';
import { inStockKeys, type RecordTradesResult, TRADE_SEEN_TABLE } from './history/trade-seen';

const DEFAULT_MIN_ITEM_SHOPS = 2;

function describeTrades(result: RecordTradesResult): string {
    if (result.skipped) {
        return `::warning::Only ${String(result.inStock)} trades in stock against ${String(result.recorded)} recorded: the feed looks broken, `
            + `new trades not recorded (a smaller market is accepted after ${String(HISTORY_SNAPSHOT.SHRINK_ACCEPT_RUNS)} such snapshots in a row)`;
    }
    const kind = result.baseline ? ' (as baseline, not new)' : '';
    return `Trades: ${String(result.appeared)} appeared${kind}, ${String(result.gone)} went`;
}

function describeRun(result: SnapshotResult): string[] {
    if (result.skipped) {
        // The schedule and a dispatch by the history Worker can both run in one hour (ADR-029); the new trades wait too
        return [`Snapshot ${String(result.ts)} was already recorded this hour; nothing written`];
    }
    const kind = result.keyframe ? ' (keyframe)' : '';
    const lines = [`Snapshot ${String(result.ts)}${kind}: ${String(result.pairs)} pairs, ${String(result.changed)} rows written`];
    return result.trades ? [...lines, describeTrades(result.trades)] : lines;
}

/**
 * Sign the new map art pictures for the Map Art page's Similar order (ADR-049 section 14)
 * @param client - D1 client
 */
async function signMapArt(client: D1Client): Promise<void> {
    if (!await canSignMapPictures(client)) {
        // Migration 0013 not applied yet: the signatures once "Deploy Workers" has run
        console.log('::notice::The history database has no map_picture.signature column yet; not signing map art.');
        return;
    }
    const { signed, invalid } = await signMapPictures(client);
    const notPictures = invalid > 0 ? `, ${String(invalid)} not pictures` : '';
    if (signed + invalid > 0) { console.log(`Map art: ${String(signed)} pictures signed${notPictures}`); }
}

function readJson<T>(path: string, schema: v.GenericSchema<unknown, T>): T {
    const parsed = v.safeParse(schema, JSON.parse(readFileSync(path, 'utf8')));
    if (!parsed.success) {
        throw new Error(`Invalid ${path}: ${v.summarize(parsed.issues)}`);
    }
    return parsed.output;
}

function requireEnvironment(name: string): string {
    const value = process.env[name];
    if (!value) {
        throw new Error(`${name} is not set`);
    }
    return value;
}

const config = readJson('public/config.json', AppConfigSchema);
const rules = readJson('public/trade_conversions.json', v.array(MappingRuleSchema));
configStore.set(config);
coreBlocksStore.set(readJson('public/core_currencies.json', v.array(v.string())));
blockConversionsStore.set(readJson('public/block_conversions.json', BlockConversionsSchema));

// The app's own pipeline (shop data worker, ADR-032): the same trades, so the same trade keys as the rows
const processed = processShopPayload(await fetchBoundedText(config.dataUrl), rules);
if (processed.kind !== 'processed') {
    throw new Error('Shop data does not match ShopDataSchema; nothing written');
}
const { trades } = processed.data;
const minShops = config.analysis.minIndependentShopsPerItem ?? DEFAULT_MIN_ITEM_SHOPS;

if (process.argv.includes('--dry-run')) {
    const rows = summarizeMarket(trades, { minShops, maxNameLength: HISTORY_SNAPSHOT.MAX_NAME_LENGTH });
    console.log(`Dry run: ${String(trades.length)} trades (${String(inStockKeys(trades).size)} in stock), ${String(rows.length)} pairs; nothing written`);
    const deals = buildShopDeals(trades, processed.data.deviations, 0);
    console.log(`Shop deals: ${String(deals.shops.length)} shops, ${String(JSON.stringify(deals).length)} bytes`);
} else {
    const client = createD1Client({
        accountId: requireEnvironment('CLOUDFLARE_ACCOUNT_ID'),
        databaseId: requireEnvironment('HISTORY_DATABASE_ID'),
        token: requireEnvironment('HISTORY_D1_TOKEN'),
    });
    const missing = await missingTables(client);
    const priceTablesMissing = missing.filter(name => name !== TRADE_SEEN_TABLE && name !== SHOP_DEALS_TABLE);
    if (priceTablesMissing.length > 0) {
        // Secrets set before the first Worker deploy: not a failure, every hourly run would fail until then
        console.log(`::notice::The history database has no ${priceTablesMissing.join(', ')} table yet. Run the "Deploy Workers" workflow first (it applies the migrations); skipping.`);
    } else {
        const trackTrades = !missing.includes(TRADE_SEEN_TABLE);
        if (!trackTrades) {
            // Migration 0003 not applied yet: record the prices, the new trades once "Deploy Workers" has run
            console.log(`::notice::The history database has no ${TRADE_SEEN_TABLE} table yet; recording prices only.`);
        }
        const recordDeals = !missing.includes(SHOP_DEALS_TABLE);
        if (!recordDeals) {
            // Migration 0005 not applied yet: the shop deals for the game mod once "Deploy Workers" has run
            console.log(`::notice::The history database has no ${SHOP_DEALS_TABLE} table yet; not recording the shop deals.`);
        }
        const deviations = recordDeals ? processed.data.deviations : undefined;
        const result = await runSnapshot({ client, trades, deviations, minShops, trackTrades, now: Date.now(), model: HISTORY_MODEL_VERSION });
        for (const line of describeRun(result)) { console.log(line); }
        await signMapArt(client);
    }
}
