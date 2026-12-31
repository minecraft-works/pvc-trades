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
import { HISTORY_MODEL_VERSION, HISTORY_SNAPSHOT } from '../src/constants/history-snapshot';
import { processShopPayload } from '../src/data-loader/shop-pipeline';
import { createDeviationCalculator } from '../src/search/deviation-calculator';
import { updateSmoothedPrices } from '../src/valuation/market-price';
import { summarizeMarket } from '../src/valuation/market-summary';
import { buildValuation } from '../src/valuation/valuation';
import { fetchBoundedText } from './history/bounded-fetch';
import { createD1Client, type D1Client } from './history/d1-client';
import { canSignMapPictures, signMapPictures } from './history/map-signatures';
import { canTwinMapPictures, twinMapPictures } from './history/map-twins';
import { collectLiveReasonablePrices, MARKET_PRICES_TABLE, readMarketPriceState, toMarketPriceMap } from './history/market-prices';
import { RATE_POINT_TABLE } from './history/rate-history';
import { buildShopDeals, readShopPlaces, SHOP_DEALS_TABLE } from './history/shop-deals';
import { missingTables, runSnapshot, type SnapshotResult } from './history/snapshot-job';
import { inStockKeys, type RecordTradesResult, TRADE_SEEN_TABLE } from './history/trade-seen';
import { loadPipelineSettings } from './pipeline/pipeline-settings';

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
 * Sign the new map art pictures for the Map Art page's Similar order (ADR-049 section 14), and find their near copies (section 17)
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
    if (!await canTwinMapPictures(client)) {
        // Migration 0017 not applied yet: the near copies once "Deploy Workers" has run
        console.log('::notice::The history database has no map_picture.twinned column yet; not looking for near copies.');
        return;
    }
    // Near copies for the Map Art page's stacks (section 17), among the pictures signed
    const { compared, pairs } = await twinMapPictures(client);
    if (compared > 0) { console.log(`Map art: ${String(compared)} pictures compared, ${String(pairs)} near copies`); }
}

function requireEnvironment(name: string): string {
    const value = process.env[name];
    if (!value) {
        throw new Error(`${name} is not set`);
    }
    return value;
}

const settings = loadPipelineSettings();
const { config } = settings;

// The app's own pipeline (shop data worker, ADR-032): the same trades, so the same trade keys as the rows
const payload = await fetchBoundedText(config.dataUrl);
const processed = processShopPayload(payload, settings);
if (processed.kind !== 'processed') {
    throw new Error('Shop data does not match ShopDataSchema; nothing written');
}
const { trades } = processed.data;
// A shop without any trade leaves no trade to take its place from: the mod must still know it (ADR-048 section 6)
const shopPlaces = readShopPlaces(JSON.parse(payload));
const minShops = config.analysis.minIndependentShopsPerItem ?? DEFAULT_MIN_ITEM_SHOPS;

if (process.argv.includes('--dry-run')) {
    const rows = summarizeMarket(trades, settings, { minShops, maxNameLength: HISTORY_SNAPSHOT.MAX_NAME_LENGTH });
    console.log(`Dry run: ${String(trades.length)} trades (${String(inStockKeys(trades).size)} in stock), ${String(rows.length)} pairs; nothing written`);
    const deals = buildShopDeals(trades, processed.data.deviations, 0, shopPlaces);
    console.log(`Shop deals: ${String(deals.shops.length)} shops, ${String(deals.closed?.length ?? 0)} closed, ${String(JSON.stringify(deals).length)} bytes`);
} else {
    const client = createD1Client({
        accountId: requireEnvironment('CLOUDFLARE_ACCOUNT_ID'),
        databaseId: requireEnvironment('HISTORY_DATABASE_ID'),
        token: requireEnvironment('HISTORY_D1_TOKEN'),
    });
    const missing = await missingTables(client);
    const optionalTables = new Set<string>([TRADE_SEEN_TABLE, SHOP_DEALS_TABLE, MARKET_PRICES_TABLE, RATE_POINT_TABLE]);
    const priceTablesMissing = missing.filter(name => !optionalTables.has(name));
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
        const recordSmoothed = !missing.includes(MARKET_PRICES_TABLE);
        if (!recordSmoothed) {
            // Migration 0020 not applied yet: the smoothed market prices once "Deploy Workers" has run
            console.log(`::notice::The history database has no ${MARKET_PRICES_TABLE} table yet; not recording smoothed market prices.`);
        }
        const recordRates = !missing.includes(RATE_POINT_TABLE);
        if (!recordRates) {
            // Migration 0021 not applied yet: the currency rate history once "Deploy Workers" has run
            console.log(`::notice::The history database has no ${RATE_POINT_TABLE} table yet; not recording currency rate history.`);
        }
        const now = Date.now();
        const ts = Math.floor(now / 1000 / 3600) * 3600;
        const previousMarketPrices = recordSmoothed ? await readMarketPriceState(client) : undefined;
        const nextPrices = previousMarketPrices
            ? updateSmoothedPrices(previousMarketPrices, collectLiveReasonablePrices(trades, settings), ts)
            : undefined;
        const historyPriceMap = nextPrices ? toMarketPriceMap(nextPrices) : undefined;
        const smoothedValuation = (recordDeals || recordRates)
            ? buildValuation(trades, settings, historyPriceMap)
            : undefined;
        let deviations = recordDeals ? processed.data.deviations : undefined;
        if (recordDeals && smoothedValuation && nextPrices) {
            const getDeviation = createDeviationCalculator(smoothedValuation, settings);
            deviations = trades.map(trade => getDeviation(trade));
        }
        const currencyGraph = recordRates ? smoothedValuation?.currencies : undefined;
        const result = await runSnapshot({
            client, trades, deviations, shopPlaces, minShops, settings, trackTrades, now, previousMarketPrices, currencyGraph,
            model: HISTORY_MODEL_VERSION, recordMarketPrices: recordSmoothed,
        });
        for (const line of describeRun(result)) { console.log(line); }
        await signMapArt(client);
    }
}
