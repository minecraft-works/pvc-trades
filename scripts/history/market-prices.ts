/**
 * Hourly 30-day EMA update of reasonable market prices, stored as one row in
 * `market_prices` (migration 0020) and served as is by `GET /market-prices`
 * (`workers/history/market-prices.ts`).
 *
 * @module scripts/history/market-prices
 */

import { isTradable } from '../../src/library.js';
import type { Trade } from '../../src/types.js';
import { calculatePairPrices } from '../../src/valuation/item-values.js';
import {
    type MarketPriceMap, reasonablePrice, type SmoothedPriceEntry, type SmoothedPriceState,
    toMarketPricesDocument, updateSmoothedPrices,
} from '../../src/valuation/market-price.js';
import { toValuationInput, type TradeInput } from '../../src/valuation/trade-input.js';
import type { ValuationSettings } from '../../src/valuation/valuation-settings.js';
import type { D1Client } from './d1-client.js';

/** Table holding the single latest smoothed market-prices row */
export const MARKET_PRICES_TABLE = 'market_prices';

const EMPTY_STATE: SmoothedPriceState = { at: 0, entries: {} };

/**
 * Compute the live snapshot's stock-weighted reasonable price for every
 * tradable single-cost `(result, cost)` pair.
 * @param trades - Processed trades
 * @param settings - Valuation settings (block conversions)
 * @returns Reasonable price per `getPairKey(result, cost)`
 */
export function collectLiveReasonablePrices(trades: readonly Trade[], settings: ValuationSettings): Map<string, number> {
    const inputs: TradeInput[] = [];
    for (const trade of trades) {
        if (!isTradable(trade)) { continue; }
        const input = toValuationInput(trade, settings.blockConversions);
        if (input) { inputs.push(input); }
    }
    const result = new Map<string, number>();
    for (const [key, entries] of calculatePairPrices(inputs)) {
        const price = reasonablePrice(entries);
        if (price !== undefined && Number.isFinite(price) && price > 0) {
            result.set(key, price);
        }
    }
    return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null;
}

/**
 * Parse a persisted EMA state JSON string safely, returning an empty state if
 * missing or malformed.
 * @param raw - JSON string from D1 `market_prices.state`
 * @returns Parsed EMA state
 */
export function parseSmoothedPriceState(raw: unknown): SmoothedPriceState {
    if (typeof raw !== 'string') { return EMPTY_STATE; }
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!isRecord(parsed)) { return EMPTY_STATE; }
        const at = typeof parsed['at'] === 'number' && Number.isFinite(parsed['at']) ? parsed['at'] : 0;
        const rawEntries = parsed['entries'];
        if (!isRecord(rawEntries)) { return { at, entries: {} }; }
        const entries: Record<string, SmoothedPriceEntry> = {};
        for (const [key, value] of Object.entries(rawEntries)) {
            if (!isRecord(value)) { continue; }
            if (typeof value['p'] === 'number' && Number.isFinite(value['p']) && value['p'] > 0
                && typeof value['t'] === 'number' && Number.isFinite(value['t'])) {
                entries[key] = { p: value['p'], t: value['t'] };
            }
        }
        return { at, entries };
    } catch {
        return EMPTY_STATE;
    }
}

/**
 * Convert an EMA state into a `MarketPriceMap` for `buildValuation()`
 * @param state - EMA state
 * @returns Map of pair key to smoothed price
 */
export function toMarketPriceMap(state: SmoothedPriceState): MarketPriceMap {
    const map = new Map<string, number>();
    for (const [key, entry] of Object.entries(state.entries)) {
        map.set(key, entry.p);
    }
    return map;
}

/**
 * Read the previous EMA state from D1 (1 primary-key lookup)
 * @param client - D1 client
 * @returns Previous state, or empty before the first write
 */
export async function readMarketPriceState(client: D1Client): Promise<SmoothedPriceState> {
    const [row] = await client.query(`SELECT state FROM ${MARKET_PRICES_TABLE} WHERE id = 1`);
    return parseSmoothedPriceState(row?.['state']);
}

/**
 * Compute and persist the updated 30-day EMA state for one hourly snapshot.
 * Idempotent for the same snapshot timestamp.
 * @param client - D1 client
 * @param trades - Processed trades
 * @param settings - Valuation settings
 * @param ts - Snapshot unix timestamp (seconds)
 * @param previous - Previously read EMA state (avoids a duplicate D1 read when already fetched)
 * @returns Updated EMA state
 */
export async function recordMarketPrices(
    client: D1Client,
    trades: readonly Trade[],
    settings: ValuationSettings,
    ts: number,
    previous?: SmoothedPriceState
): Promise<SmoothedPriceState> {
    const base = previous ?? await readMarketPriceState(client);
    const live = collectLiveReasonablePrices(trades, settings);
    const next = updateSmoothedPrices(base, live, ts);
    const body = JSON.stringify(toMarketPricesDocument(next));
    const state = JSON.stringify(next);
    await client.query(
        `INSERT OR REPLACE INTO ${MARKET_PRICES_TABLE}(id, ts, body, state) VALUES (1, ?1, ?2, ?3)`,
        [ts, body, state]
    );
    return next;
}
