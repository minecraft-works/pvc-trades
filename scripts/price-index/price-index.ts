/**
 * Price index prototype (ADR-037 draft, investigation only): a
 * currency-independent price per item, so offers paid in different currencies
 * can be judged against one reference. Pure; not used by the app.
 *
 * Every offer is converted to emerald-equivalents at the currency graph's mid
 * rate. Per item the offers form one market per currency; the index
 * candidates are computed from those markets.
 * @module scripts/price-index/price-index
 */

/** Where an offer is, for independent-shop counting (ADR-001) */
export interface ShopLocation {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly owner?: string | undefined;
}

/** One in-stock, single-cost offer of a good for a currency, in base units */
export interface PricedOffer {
    /** Lowercase valuation name of the item received */
    readonly item: string;
    /** Lowercase valuation name of the currency paid */
    readonly currency: string;
    /** Currency units per item unit */
    readonly price: number;
    readonly shop: ShopLocation;
}

/** Counts independent shops among offers (the app's `countIndependentShops`) */
export type ShopCounter = (shops: readonly ShopLocation[]) => number;

/** One item's offers in one currency */
export interface CurrencyMarket {
    readonly currency: string;
    /** Median price in the currency */
    readonly median: number;
    /** Median price in emerald-equivalents */
    readonly value: number;
    readonly offers: number;
    readonly shops: number;
    /** Enough independent shops to stand as a market price */
    readonly trusted: boolean;
}

/** Index candidates of one item, all in emerald-equivalents per unit */
export interface ItemIndex {
    readonly item: string;
    /** Markets by currency, cheapest first */
    readonly markets: readonly CurrencyMarket[];
    /** Independent shops over all currencies */
    readonly shops: number;
    /** A: median of all offers after conversion (what `getValue()` does, buy side only) */
    readonly pooledMedian: number | undefined;
    /** B: 25th percentile of all offers after conversion */
    readonly pooledP25: number | undefined;
    /** C: the cheapest trusted currency market's median */
    readonly cheapestMarket: CurrencyMarket | undefined;
    /** D: median of the trusted markets' medians, each currency counting once */
    readonly medianOfMarkets: number | undefined;
}

/** Options for {@link buildPriceIndex} */
export interface PriceIndexOptions {
    /** Emerald value of one unit of each currency (lowercase), e.g. the currency graph's mid rates */
    readonly rates: ReadonlyMap<string, number>;
    /** Independent shops a market (and the pooled market) needs */
    readonly minShops: number;
    readonly countShops: ShopCounter;
}

/**
 * Quantile with linear interpolation
 * @param values - Numbers, any order
 * @param q - Quantile in [0, 1]
 * @returns The quantile, or undefined for no values
 * @example quantile([1, 2, 3, 4], 0.5) // 2.5
 */
export function quantile(values: readonly number[], q: number): number | undefined {
    if (values.length === 0) { return undefined; }
    const sorted = values.toSorted((a, b) => a - b);
    const position = (sorted.length - 1) * q;
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    const low = sorted[lower] ?? 0;
    const high = sorted[upper] ?? low;
    return low + (high - low) * (position - lower);
}

/**
 * Median
 * @param values - Numbers, any order
 * @returns The median, or undefined for no values
 */
export function median(values: readonly number[]): number | undefined {
    return quantile(values, 0.5);
}

function toMarket(currency: string, offers: readonly PricedOffer[], rate: number, options: PriceIndexOptions): CurrencyMarket {
    const shops = options.countShops(offers.map(offer => offer.shop));
    const price = median(offers.map(offer => offer.price)) ?? 0;
    return { currency, shops, median: price, value: price * rate, offers: offers.length, trusted: shops >= options.minShops };
}

function groupBy<T>(values: readonly T[], keyOf: (value: T) => string): ReadonlyMap<string, readonly T[]> {
    const keys = new Set(values.map(value => keyOf(value)));
    return new Map([...keys].map(key => [key, values.filter(value => keyOf(value) === key)]));
}

function indexItem(item: string, offers: readonly PricedOffer[], options: PriceIndexOptions): ItemIndex {
    const markets: CurrencyMarket[] = [];
    const values: number[] = [];
    for (const [currency, group] of groupBy(offers, offer => offer.currency)) {
        const rate = options.rates.get(currency);
        if (rate === undefined) { continue; }
        markets.push(toMarket(currency, group, rate, options));
        values.push(...group.map(offer => offer.price * rate));
    }
    markets.sort((a, b) => a.value - b.value);
    const shops = options.countShops(offers.filter(offer => options.rates.has(offer.currency)).map(offer => offer.shop));
    const pooledTrusted = shops >= options.minShops;
    const trustedMarkets = markets.filter(market => market.trusted);
    return {
        item,
        markets,
        shops,
        pooledMedian: pooledTrusted ? median(values) : undefined,
        pooledP25: pooledTrusted ? quantile(values, 0.25) : undefined,
        cheapestMarket: trustedMarkets[0],
        medianOfMarkets: median(trustedMarkets.map(market => market.value)),
    };
}

/**
 * Build the index candidates for every item
 * @param offers - In-stock single-cost offers of goods for currencies, in base units
 * @param options - Rates, trust threshold and shop counter
 * @returns Index per item (lowercase name); offers in currencies without a rate are left out
 * @example
 * const index = buildPriceIndex(offers, { rates: new Map([['emerald', 1], ['diamond', 157]]), minShops: 2, countShops });
 * index.get('golden carrot')?.cheapestMarket // { currency: 'emerald', value: 0.49, ... }
 */
export function buildPriceIndex(offers: readonly PricedOffer[], options: PriceIndexOptions): ReadonlyMap<string, ItemIndex> {
    const index = new Map<string, ItemIndex>();
    for (const [item, group] of groupBy(offers, offer => offer.item)) {
        index.set(item, indexItem(item, group, options));
    }
    return index;
}

/** Rough judgement of a price ratio (price / reference) */
export type Verdict = 'good' | 'fair' | 'bad';

/**
 * Judge a price ratio with a neutral band around the reference
 * @param ratio - Price / reference
 * @param band - Half-width of the neutral band (0.1: within ±10 % is fair)
 * @returns Good below the band, bad above it
 */
export function verdictOf(ratio: number, band = 0.1): Verdict {
    if (ratio < 1 - band) { return 'good'; }
    if (ratio > 1 + band) { return 'bad'; }
    return 'fair';
}

/** How two judgements of the same offer differ */
export interface Disagreement {
    /** One says good, the other bad */
    readonly flip: boolean;
    /** Factor between the two ratios, ≥ 1 (2: one judges the offer twice as dear as the other) */
    readonly gap: number;
}

/**
 * Compare the same-currency judgement with the index judgement of one offer
 * @param sameCurrency - Price / same-currency median
 * @param indexed - Price / index
 * @returns Whether the verdicts flip and how far apart the ratios are
 * @example compareJudgements(0.25, 4) // { flip: true, gap: 16 }
 */
export function compareJudgements(sameCurrency: number, indexed: number): Disagreement {
    const verdicts = new Set([verdictOf(sameCurrency), verdictOf(indexed)]);
    const gap = Math.max(sameCurrency / indexed, indexed / sameCurrency);
    return { flip: verdicts.has('good') && verdicts.has('bad'), gap };
}

/**
 * Split an index judgement into the offer within its own currency market and
 * that market against the index: price / index = (price / market) × (market / index)
 * @param value - Offer price in emerald-equivalents
 * @param market - The offer's currency market
 * @param reference - The index
 * @returns Both factors; `premium` > 1 means the whole currency market is dearer than the index
 * @example decompose(2.45, { value: 9.8 }, 0.49) // { withinMarket: 0.25, premium: 20 }
 */
export function decompose(value: number, market: Pick<CurrencyMarket, 'value'>, reference: number): { readonly withinMarket: number; readonly premium: number } {
    return { withinMarket: value / market.value, premium: market.value / reference };
}

// ============================================================================
// Currency graph checks
// ============================================================================

/** A direct market between two currencies, as the currency graph reads it (ADR-019) */
export interface RateEdge {
    /** Item currency (lowercase) */
    readonly from: string;
    /** Price currency (lowercase) */
    readonly to: string;
    /** Median `to` units per `from` unit on that side */
    readonly buy: number | undefined;
    readonly sell: number | undefined;
    readonly shops: number;
}

/** A → B → C composed against the direct A → C rate */
export interface TriangleCheck {
    readonly path: readonly [string, string, string];
    readonly direct: number;
    readonly composed: number;
    /** composed / direct; 1 is consistent */
    readonly factor: number;
    /** Fewest independent shops on any of the three legs */
    readonly shops: number;
}

/**
 * Mid rate of an edge: geometric mean of buy and sell, or whichever exists
 * @param edge - Direct market
 * @returns `to` units per `from` unit
 */
function midRate(edge: RateEdge): number | undefined {
    if (edge.buy !== undefined && edge.sell !== undefined) { return Math.sqrt(edge.buy * edge.sell); }
    return edge.buy ?? edge.sell;
}

/**
 * Check every triangle of direct markets: does A → B → C give the same mid
 * rate as A → C? Each edge is read in both directions (A in B is 1 / B in A).
 * @param edges - Direct markets
 * @returns One check per triangle with all three legs present, nodes in alphabetical order
 */
export function checkTriangles(edges: readonly RateEdge[]): readonly TriangleCheck[] {
    const rates = new Map<string, { readonly rate: number; readonly shops: number }>();
    for (const edge of edges) {
        const rate = midRate(edge);
        if (rate === undefined || rate <= 0) { continue; }
        rates.set(`${edge.from}|${edge.to}`, { rate, shops: edge.shops });
        if (!rates.has(`${edge.to}|${edge.from}`)) { rates.set(`${edge.to}|${edge.from}`, { rate: 1 / rate, shops: edge.shops }); }
    }
    const nodes = [...new Set(edges.flatMap(edge => [edge.from, edge.to]))].toSorted((a, b) => a.localeCompare(b));
    const triples = nodes.flatMap((a, first) => nodes.slice(first + 1).flatMap((b, offset) =>
        nodes.slice(first + offset + 2).map(c => [a, b, c] as const)));
    const checks: TriangleCheck[] = [];
    for (const path of triples) {
        const [a, b, c] = path;
        const ab = rates.get(`${a}|${b}`);
        const bc = rates.get(`${b}|${c}`);
        const ac = rates.get(`${a}|${c}`);
        if (!ab || !bc || !ac) { continue; }
        const composed = ab.rate * bc.rate;
        checks.push({ path, composed, direct: ac.rate, factor: composed / ac.rate, shops: Math.min(ab.shops, bc.shops, ac.shops) });
    }
    return checks;
}
