/**
 * Reasonable Market Price & 30-Day EMA Smoothing (ADR-069)
 *
 * One price definition used everywhere (Exchange Rates, Deal %, Price Graph,
 * Bulk planner, Trade chains, and shop-deals for the game mod):
 *
 * 1. **Per snapshot (`reasonablePrice`)**: stock-weighted interpolated lower
 *    quantile (`q = 0.20`) of in-stock offers for a `(result, cost)` pair, with
 *    each owner capped at 25 % of a multi-owner market's total weight so no
 *    single mega-shop or infinite-stock admin shop can dominate. Because every
 *    market is oriented `(result, cost)`, the same function gives the
 *    competitive ask for Buying (`a|b`) and — inverted — the competitive bid
 *    for Selling (`b|a`).
 * 2. **Over time (`updateSmoothedPrices`)**: hourly exponential moving average
 *    in log-price space with a 14-day half-life (`τ ≈ 20.2 days`), keeping
 *    unseen pairs for 30 days so a temporary buyout does not immediately shift
 *    what counts as reasonable.
 * 3. **Live blend (`blendMarketPrice`)**: combines the 30-day smoothed price
 *    with a 5 % live nudge (or uses the live price alone when offline or for a
 *    brand-new pair).
 *
 * @module valuation/market-price
 */

/** One priced shop listing for stock-weighted market pricing */
export interface StockedPrice {
    readonly price: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Shop owner; prices from one owner share the per-owner weight cap */
    readonly owner?: string | undefined;
    /** Units of the result item available in stock (Infinity for admin shops); defaults to 1 when omitted */
    readonly stock?: number | undefined;
}

/** Quantile of available stock from cheapest up that sets a pair's reasonable price */
const MARKET_PRICE_QUANTILE = 0.2;

/** Maximum share of a multi-owner market's weight that any single owner can hold */
const MARKET_PRICE_OWNER_CAP = 0.25;

/** Half-life of the historical price EMA, in seconds (14 days) */
export const EMA_HALF_LIFE_SECONDS = 14 * 86_400;

/** Time constant τ of the EMA in seconds (`half-life / ln 2 ≈ 20.2 days`) */
const EMA_TAU_SECONDS = EMA_HALF_LIFE_SECONDS / Math.LN2;

/** Pairs unseen for longer than this (30 days) drop out of the smoothed price table */
export const EMA_MAX_AGE_SECONDS = 30 * 86_400;

/** Weight of the live snapshot when blending with the historical smoothed price (in log space) */
const LIVE_BLEND_WEIGHT = 0.05;

/** Schema version of the `/market-prices` document */
export const MARKET_PRICES_VERSION = 1;

/** Fallback stock assigned to infinite-stock (admin) shops when no finite-stock shop exists */
const DEFAULT_INFINITE_STOCK = 64;

/** Maximum iterations for iterative per-owner weight capping */
const CAP_ITERATIONS = 10;

/** Convergence tolerance for owner weight capping */
const CAP_TOLERANCE = 1e-9;

/** Significant digits kept in persisted smoothed prices */
const STORED_PRECISION = 6;

/** Per-pair smoothed price map keyed by `getPairKey(result, cost)` */
export type MarketPriceMap = ReadonlyMap<string, number>;

/** One persisted pair in the hourly EMA state */
export interface SmoothedPriceEntry {
    /** Smoothed reasonable price (cost units per result unit) */
    readonly p: number;
    /** Last snapshot unix timestamp (seconds) where this pair was present */
    readonly t: number;
}

/** Full EMA state persisted in D1 between hourly snapshots */
export interface SmoothedPriceState {
    /** Snapshot unix timestamp (seconds) of this state */
    readonly at: number;
    /** Entries keyed by `getPairKey(result, cost)` */
    readonly entries: Readonly<Record<string, SmoothedPriceEntry>>;
}

/** Public `/market-prices` response body served by `workers/history` */
export interface MarketPricesDocument {
    readonly v: number;
    /** Snapshot unix timestamp (seconds); 0 when no snapshot has been recorded yet */
    readonly at: number;
    /** Smoothed reasonable price per `item|currency` pair key */
    readonly prices: Readonly<Record<string, number>>;
}

interface WeightedPrice {
    readonly price: number;
    readonly weight: number;
}

function isPositiveFinite(value: number | undefined): value is number {
    return value !== undefined && Number.isFinite(value) && value > 0;
}

function ownerKey(entry: StockedPrice): string {
    return entry.owner ? entry.owner.toLowerCase() : `${String(entry.x)},${String(entry.y)},${String(entry.z)}`;
}

function entryStock(entry: StockedPrice, infiniteStock: number): number {
    const { stock } = entry;
    if (stock === undefined) { return 1; }
    return Number.isFinite(stock) ? Math.max(1, stock) : infiniteStock;
}

function maxFiniteStock(entries: readonly StockedPrice[]): number {
    let maximum = 0;
    for (const entry of entries) {
        if (entry.stock !== undefined && Number.isFinite(entry.stock) && entry.stock > maximum) {
            maximum = entry.stock;
        }
    }
    return maximum > 0 ? maximum : DEFAULT_INFINITE_STOCK;
}

function capOwnerWeights(ownerTotals: ReadonlyMap<string, number>, capShare: number): ReadonlyMap<string, number> {
    const weights = new Map(ownerTotals);
    const effectiveCap = Math.max(capShare, 1 / weights.size);
    if (weights.size <= 1 || effectiveCap >= 1) { return weights; }
    for (let iteration = 0; iteration < CAP_ITERATIONS; iteration++) {
        let sum = 0;
        for (const weight of weights.values()) { sum += weight; }
        const cap = sum * effectiveCap;
        let changed = false;
        for (const [key, weight] of weights) {
            if (weight > cap + CAP_TOLERANCE) {
                weights.set(key, cap);
                changed = true;
            }
        }
        if (!changed) { break; }
    }
    return weights;
}

function buildWeightedEntries(entries: readonly StockedPrice[], capShare: number): readonly WeightedPrice[] {
    const infiniteStock = maxFiniteStock(entries);
    const ownerTotals = new Map<string, number>();
    for (const entry of entries) {
        const key = ownerKey(entry);
        ownerTotals.set(key, (ownerTotals.get(key) ?? 0) + entryStock(entry, infiniteStock));
    }
    const capped = capOwnerWeights(ownerTotals, capShare);
    return entries
        .map((entry) => {
            const key = ownerKey(entry);
            const raw = ownerTotals.get(key) ?? 1;
            const limit = capped.get(key) ?? raw;
            return { price: entry.price, weight: entryStock(entry, infiniteStock) * (limit / raw) };
        })
        .toSorted((a, b) => a.price - b.price);
}

function interpolateWeightedQuantile(weighted: readonly WeightedPrice[], quantile: number): number | undefined {
    let totalWeight = 0;
    for (const item of weighted) { totalWeight += item.weight; }
    if (totalWeight <= 0) { return weighted[0]?.price; }

    const target = totalWeight * quantile;
    let cumulative = 0;
    for (const [index, item] of weighted.entries()) {
        const mid = cumulative + item.weight / 2;
        if (mid >= target) {
            const previous = weighted[index - 1];
            if (!previous) { return item.price; }
            const previousMid = cumulative - previous.weight / 2;
            const span = mid - previousMid;
            const fraction = span > 0 ? (target - previousMid) / span : 0;
            return previous.price + fraction * (item.price - previous.price);
        }
        cumulative += item.weight;
    }
    return weighted.at(-1)?.price;
}

/**
 * Stock-weighted interpolated lower quantile of in-stock offers for one pair,
 * with per-owner weight capping so no single mega-shop or admin shop dominates.
 *
 * @param entries - In-stock offers for one `(result, cost)` pair
 * @param quantile - Quantile in (0, 1), defaults to 0.20
 * @param capShare - Max weight share per owner, defaults to 0.25
 * @returns Reasonable unit price, or undefined for an empty array
 */
export function reasonablePrice(
    entries: readonly StockedPrice[],
    quantile: number = MARKET_PRICE_QUANTILE,
    capShare: number = MARKET_PRICE_OWNER_CAP
): number | undefined {
    if (entries.length === 0) { return undefined; }
    if (entries.length === 1) { return entries[0]?.price; }
    return interpolateWeightedQuantile(buildWeightedEntries(entries, capShare), quantile);
}

/**
 * Blend a pair's live reasonable price with its 30-day smoothed historical
 * price in log space, or return whichever is available.
 *
 * @param livePrice - Live snapshot's reasonable price
 * @param historyPrice - Smoothed historical price from `/market-prices`
 * @param liveWeight - Weight of the live price (defaults to 0.05)
 * @returns Effective market price, or undefined when neither is positive and finite
 */
export function blendMarketPrice(
    livePrice: number | undefined,
    historyPrice: number | undefined,
    liveWeight: number = LIVE_BLEND_WEIGHT
): number | undefined {
    const validLive = isPositiveFinite(livePrice);
    const validHistory = isPositiveFinite(historyPrice);
    if (validLive && validHistory) {
        return Math.exp(liveWeight * Math.log(livePrice) + (1 - liveWeight) * Math.log(historyPrice));
    }
    if (validLive) { return livePrice; }
    return validHistory ? historyPrice : undefined;
}

function stepEma(live: number, prior: SmoothedPriceEntry | undefined, alpha: number): number {
    const raw = prior && isPositiveFinite(prior.p)
        ? Math.exp(alpha * Math.log(live) + (1 - alpha) * Math.log(prior.p))
        : live;
    return Number(raw.toPrecision(STORED_PRECISION));
}

/**
 * Advance the 30-day EMA state by one hourly snapshot.
 *
 * - Pairs present now update in log-price space with `α = 1 − exp(−Δt / τ)`
 *   (or initialise directly to their live price if new).
 * - Pairs absent now keep their last smoothed price until unseen for longer
 *   than {@link EMA_MAX_AGE_SECONDS} (30 days).
 *
 * @param previous - Previous EMA state (pass `{ at: 0, entries: {} }` on the first run)
 * @param current - Current snapshot's `reasonablePrice` per pair key
 * @param nowTs - Current snapshot unix timestamp (seconds)
 * @returns Updated EMA state
 */
export function updateSmoothedPrices(
    previous: SmoothedPriceState,
    current: ReadonlyMap<string, number>,
    nowTs: number
): SmoothedPriceState {
    const dt = Math.max(0, nowTs - previous.at);
    const alpha = previous.at > 0 && dt > 0 ? 1 - Math.exp(-dt / EMA_TAU_SECONDS) : 1;
    const entries: Record<string, SmoothedPriceEntry> = {};

    for (const [key, live] of current) {
        if (!isPositiveFinite(live)) { continue; }
        entries[key] = { p: stepEma(live, previous.entries[key], alpha), t: nowTs };
    }

    for (const [key, prior] of Object.entries(previous.entries)) {
        if (!Object.hasOwn(entries, key) && nowTs - prior.t <= EMA_MAX_AGE_SECONDS && isPositiveFinite(prior.p)) {
            entries[key] = prior;
        }
    }

    return { at: nowTs, entries };
}

/**
 * Project the internal EMA state into the compact public `/market-prices` document
 * @param state - EMA state
 * @returns Public document with only `v`, `at`, and `prices`
 */
export function toMarketPricesDocument(state: SmoothedPriceState): MarketPricesDocument {
    const prices: Record<string, number> = {};
    for (const [key, entry] of Object.entries(state.entries)) {
        prices[key] = entry.p;
    }
    return { v: MARKET_PRICES_VERSION, at: state.at, prices };
}
