/**
 * Can the graph be the main strategy? (ADR-037 draft): fits the mixed-effects
 * price graph (Country-Product-Dummy with a random effect per market) to
 * `public/data.json`, estimates its shrinkage from the data, and compares
 * graph-based Deal % strategies with today's and the cheapest-market one.
 * Prints Markdown. Reads only local files; changes nothing.
 *
 * Usage: npx tsx scripts/price-graph-main.ts
 */
import { QUICK_SEARCH } from '../src/constants/thresholds';
import { formatName } from '../src/formatting';
import { isEstimate } from '../src/search/deviation';
import { createDeviationCalculator } from '../src/search/deviation-calculator';
import { getRealStock } from '../src/search/shop-filter';
import type { Trade } from '../src/types';
import { getPairKey, getPairPrice } from '../src/valuation/item-identity';
import { reasonablePrice as appMedian } from '../src/valuation/market-price';
import { countIndependentShops } from '../src/valuation/statistics';
import { loadMarket } from './price-index/load-market';
import { connectedTo, fitMarketReferences, fitPotentials, type MarketObservation, type MarketReference } from './price-index/price-graph';
import { buildPriceIndex, median, type PricedOffer, quantile } from './price-index/price-index';

const { config, settings, trades, valuation, rates, countShops } = loadMarket();
const minShops = config.analysis.minIndependentShopsPerItem ?? 2;
const DEALS = QUICK_SEARCH.DEALS_ONLY_MAX_PERCENT;
const ANCHOR = 'emerald';
const FOLDS = 5;
/** Robust standard deviation from the median absolute value (normal distribution) */
const MAD_TO_SIGMA = 0.6745;
const MAX_SPREAD = 1.5;
/** Another currency becomes the yardstick only when it is at least this much cheaper (covers the exchange margin and the walk) */
const MIN_SWITCH_GAP = 1.5;

const fmt = (value: number | undefined): string => {
    if (value === undefined || !Number.isFinite(value)) { return '—'; }
    if (value >= 100) { return Math.round(value).toLocaleString('en'); }
    return Number(value.toPrecision(value >= 1 ? 3 : 2)).toString();
};
const times = (value: number | undefined): string => (value === undefined ? '—' : `×${fmt(value)}`);
const share = (part: number, whole: number): string => `${String(part)} (${whole === 0 ? 0 : Math.round((part / whole) * 100)}%)`;
const toPercent = (ratio: number): number => Math.max(-99, Math.min(999, Math.round((ratio - 1) * 100)));
const pct = (ratio: number | undefined): string => {
    if (ratio === undefined) { return '—'; }
    const percent = toPercent(ratio);
    if (percent > 0) { return `+${String(percent)}%`; }
    return percent < 0 ? `−${String(-percent)}%` : '0%';
};
function table(header: readonly string[], rows: readonly (readonly string[])[]): void {
    console.log(`| ${header.join(' | ')} |`);
    console.log(`|${header.map(() => '---').join('|')}|`);
    for (const row of rows) { console.log(`| ${row.join(' | ')} |`); }
    console.log('');
}
const robustVariance = (values: readonly number[]): number => ((median(values.map(value => Math.abs(value))) ?? 0) / MAD_TO_SIGMA) ** 2;

// ---------------------------------------------------------------------------
// Markets
// ---------------------------------------------------------------------------

const currencies = new Set(rates.keys());
const spreadOf = (currency: string): number | undefined => {
    if (currency === ANCHOR) { return 1; }
    const quote = valuation.currencies.quote(currency, 'Emerald');
    return quote?.buy === undefined || quote.sell === undefined ? undefined : quote.buy / quote.sell;
};
const tightRates = new Map([...rates].filter(([currency]) => (spreadOf(currency) ?? Number.POSITIVE_INFINITY) <= MAX_SPREAD));
interface Market extends MarketObservation {
    readonly prices: readonly number[];
}
const markets: Market[] = [];
for (const [key, entries] of valuation.pairPrices) {
    const [result = '', cost = ''] = key.split('|', 2);
    const price = appMedian(entries);
    if (result === cost || price === undefined || price <= 0) { continue; }
    markets.push({ result, cost, logPrice: Math.log(price), shops: countIndependentShops(entries, settings), prices: entries.map(entry => entry.price) });
}
const marketOf = new Map(markets.map(market => [getPairKey(market.result, market.cost), market]));
const marketsPerItem = new Map<string, number>();
for (const market of markets) {
    for (const node of [market.result, market.cost]) { marketsPerItem.set(node, (marketsPerItem.get(node) ?? 0) + 1); }
}
const isGoods = (market: Market): boolean => currencies.has(market.cost) && !currencies.has(market.result);

// ---------------------------------------------------------------------------
// 1. Shrinkage from the data
// ---------------------------------------------------------------------------

// σ²: one offer around the median of the other offers of its market
const offerDeviations: number[] = [];
const wide = markets.filter(market => market.shops >= 3);
for (const market of wide) {
    for (const [i, price] of market.prices.entries()) {
        const others = median(market.prices.filter((_, other) => other !== i));
        if (others !== undefined) { offerDeviations.push(Math.log(price / others)); }
    }
}
const withinVariance = robustVariance(offerDeviations);

// τ²: a hidden market around the graph's prediction from everything else, less its own sampling noise
const trustedPerItem = new Map<string, number>();
const trustedGoods = markets.filter(entry => isGoods(entry) && entry.shops >= minShops);
for (const market of trustedGoods) {
    trustedPerItem.set(market.result, (trustedPerItem.get(market.result) ?? 0) + 1);
}
const tests = markets.filter(market => isGoods(market) && market.shops >= minShops && (trustedPerItem.get(market.result) ?? 0) >= 2);
/**
 * Graph prediction of each test market with the market hidden (k-fold)
 * @param shrinkage - Shrinkage for the edge weights
 * @returns Log prediction per test market
 */
function crossValidate(shrinkage: number): ReadonlyMap<Market, number> {
    const predicted = new Map<Market, number>();
    for (let fold = 0; fold < FOLDS; fold++) {
        const held = tests.filter((_, i) => i % FOLDS === fold);
        const hidden = new Set(held);
        const edges = markets.filter(market => !hidden.has(market)).map(market => ({ ...market, weight: market.shops / (1 + market.shops / shrinkage) }));
        const values = fitPotentials(edges, { anchor: ANCHOR });
        for (const market of held) {
            const result = values.get(market.result);
            const cost = values.get(market.cost);
            if (result !== undefined && cost !== undefined) { predicted.set(market, result - cost); }
        }
    }
    return predicted;
}
let shrinkage = 1;
let predictions = crossValidate(shrinkage);
for (let round = 0; round < 3; round++) {
    const residuals = [...predictions].map(([market, predicted]) => market.logPrice - predicted);
    const meanNoise = withinVariance * (median([...predictions.keys()].map(market => 1 / market.shops)) ?? 1);
    const betweenVariance = Math.max(robustVariance(residuals) - meanNoise, 1e-6);
    shrinkage = withinVariance / betweenVariance;
    predictions = crossValidate(shrinkage);
}
console.log('## 1. Shrinkage estimated from the data\n');
console.log(`One shop's price around its market: σ = ${fmt(Math.sqrt(withinVariance))} (log), ×${fmt(Math.exp(Math.sqrt(withinVariance)))} typical, from ${String(offerDeviations.length)} offers of markets with ≥ 3 shops.`);
console.log(`A market around the graph (hidden-market prediction, ${String(predictions.size)} markets): shrinkage k = σ²/τ² = ${fmt(shrinkage)} shops.`);
const weightOf = (shops: number): string => `${String(shops)} shop${shops > 1 ? 's' : ''} ${String(Math.round((100 * shops) / (shops + shrinkage)))}%`;
console.log(`So a market's own median weighs shops / (shops + ${fmt(shrinkage)}): ${[1, 2, 3, 5, 10].map(shops => weightOf(shops)).join(', ')}.\n`);

// Check: one offer alone, the graph alone, or the shrunk mix, against the median of the market's other offers
console.log('Check on a simulated one-shop market: each offer of a market with ≥ 3 shops is the only data in its market (the graph prediction hides the market); truth is the median of the other offers.\n');
const grid = [0, 0.25, 0.5, shrinkage, 1, 2, 4, Number.POSITIVE_INFINITY].toSorted((a, b) => a - b);
table(['k (shops)', 'Weight of the one offer', 'Median error', 'P75 error', 'Within ×2'], grid.map(k => {
    const errors: number[] = [];
    for (const [market, predicted] of predictions) {
        if (market.shops < 3) { continue; }
        for (const [i, price] of market.prices.entries()) {
            const truth = median(market.prices.filter((_, other) => other !== i));
            if (truth === undefined) { continue; }
            const weight = Number.isFinite(k) ? 1 / (1 + k) : 0;
            errors.push(Math.exp(Math.abs(weight * Math.log(price) + (1 - weight) * predicted - Math.log(truth))));
        }
    }
    let label = fmt(k);
    if (k === 0) { label = '0 (own offer only)'; } else if (!Number.isFinite(k)) { label = '∞ (graph only)'; } else if (k === shrinkage) { label = `${fmt(k)} (estimated)`; }
    return [label, `${String(Math.round((Number.isFinite(k) ? 1 / (1 + k) : 0) * 100))}%`, times(median(errors)), times(quantile(errors, 0.75)), share(errors.filter(error => error <= 2).length, errors.length)];
}));

// ---------------------------------------------------------------------------
// 2. Full fit and strategies
// ---------------------------------------------------------------------------

const started = performance.now();
const references = fitMarketReferences(markets, { anchor: ANCHOR, shrinkage });
const values = fitPotentials(markets.map(market => ({ ...market, weight: market.shops / (1 + market.shops / shrinkage) })), { anchor: ANCHOR });
const connected = connectedTo(markets.map(market => ({ ...market, weight: 1 })), ANCHOR);
console.log(`Full fit of ${String(markets.length)} markets: ${String(Math.round(performance.now() - started))} ms in Node; ${String(connected.size)} items and currencies connected to Emerald.\n`);

const getDeviation = createDeviationCalculator(valuation, settings);
interface Row {
    readonly trade: Trade;
    readonly item: string;
    readonly currency: string;
    /** Currency units per item unit */
    readonly price: number;
    /** Emerald-equivalents per unit at the exchange rate */
    readonly value: number;
    readonly market: Market;
}
const rows: Row[] = [];
for (const trade of trades) {
    const pair = trade.stock > 0 ? getPairPrice(trade, settings.blockConversions) : undefined;
    const item = pair?.resultName.toLowerCase() ?? '';
    const currency = pair?.costName.toLowerCase() ?? '';
    const rate = rates.get(currency);
    const market = marketOf.get(getPairKey(item, currency));
    if (pair && rate !== undefined && !currencies.has(item) && market) {
        rows.push({ trade, item, currency, market, price: pair.price, value: pair.price * rate });
    }
}
const rowsByItem = new Map<string, Row[]>();
for (const row of rows) { rowsByItem.set(row.item, [...(rowsByItem.get(row.item) ?? []), row]); }
const marketsByItem = new Map<string, Market[]>();
const goodsMarkets = markets.filter(entry => isGoods(entry));
for (const market of goodsMarkets) { marketsByItem.set(market.result, [...(marketsByItem.get(market.result) ?? []), market]); }

interface Judgement {
    readonly ratio: number;
    /** Own market below minShops: shown "≈", never a deal or an alert */
    readonly estimate: boolean;
}
type Judge = (row: Row) => Judgement | undefined;
/**
 * Enough evidence for a graph judgement: a trusted own market, or other markets of the item
 * @param row - Offer
 * @returns True when the offer can be judged
 */
const hasEvidence = (row: Row): boolean => row.market.shops >= minShops || (marketsPerItem.get(row.item) ?? 0) >= 2;
const estimateOf = (row: Row): boolean => row.market.shops < minShops;
const referenceOf = (market: Market): MarketReference | undefined => references.get(market);
/**
 * The cash reference of an offer, shared by all offers of its item: the
 * cheapest of the item's trusted markets in tight currencies at the exchange
 * rate; without a trusted one the cheapest thin one; without any, the
 * offer's own market
 * @param row - Offer
 * @param own - Own market's reference in emeralds
 * @param pickReference - Log reference of a market
 * @returns Emeralds per unit
 */
function cashReference(row: Row, own: number, pickReference: (market: Market) => number | undefined): number {
    const inCash = (list: readonly Market[]): number[] => list.flatMap(market => {
        const reference = pickReference(market);
        return reference === undefined ? [] : [Math.exp(reference) * (tightRates.get(market.cost) ?? 0)];
    });
    const tight = (marketsByItem.get(row.item) ?? []).filter(market => tightRates.has(market.cost));
    const trusted = inCash(tight.filter(market => market.shops >= minShops));
    const any = inCash(tight);
    if (trusted.length > 0) { return Math.min(...trusted); }
    return any.length > 0 ? Math.min(...any) : own;
}

const cheapestIndex = buildPriceIndex(rows.map(row => ({ item: row.item, currency: row.currency, price: row.price, shop: { x: row.trade.x, y: row.trade.y, z: row.trade.z, owner: row.trade.shopOwner } } satisfies PricedOffer)), { rates: tightRates, minShops, countShops });
const judges: readonly { readonly key: string; readonly label: string; readonly judge: Judge }[] = [
    {
        key: 'Today', label: 'same-currency median, else ≈ at exchange rates',
        judge: row => {
            const deviation = getDeviation(row.trade);
            return deviation ? { ratio: deviation.ratio, estimate: isEstimate(deviation) } : undefined;
        },
    },
    {
        key: 'C′', label: 'cheapest trusted market at tight rates (raw medians)',
        judge: row => {
            const cheapest = tightRates.has(row.currency) ? cheapestIndex.get(row.item)?.cheapestMarket : undefined;
            if (cheapest) { return { ratio: row.value / cheapest.value, estimate: estimateOf(row) }; }
            const deviation = getDeviation(row.trade);
            return deviation ? { ratio: deviation.ratio, estimate: isEstimate(deviation) } : undefined;
        },
    },
    {
        key: 'G1', label: 'graph only, in the offer\'s currency',
        judge: row => {
            const reference = referenceOf(row.market);
            return reference && hasEvidence(row) ? { ratio: row.price / Math.exp(reference.logPredicted), estimate: estimateOf(row) } : undefined;
        },
    },
    {
        key: 'G2', label: 'one index per item in emeralds, offers at exchange rates',
        judge: row => {
            const value = values.get(row.item);
            return value !== undefined && hasEvidence(row) ? { ratio: row.value / Math.exp(value), estimate: estimateOf(row) } : undefined;
        },
    },
    {
        key: 'G3a', label: 'mixed graph, in the offer\'s currency',
        judge: row => {
            const reference = referenceOf(row.market);
            return reference && hasEvidence(row) ? { ratio: row.price / Math.exp(reference.logReference), estimate: estimateOf(row) } : undefined;
        },
    },
    {
        key: 'G3', label: 'mixed graph + cheapest market at tight rates',
        judge: row => {
            const reference = referenceOf(row.market);
            const own = reference && hasEvidence(row) ? Math.exp(reference.logReference) : undefined;
            if (own === undefined) { return own; }
            if (!tightRates.has(row.currency)) { return { ratio: row.price / own, estimate: estimateOf(row) }; }
            const cash = cashReference(row, own * (tightRates.get(row.currency) ?? 0), market => referenceOf(market)?.logReference);
            return { ratio: row.value / cash, estimate: estimateOf(row) };
        },
    },
    {
        key: 'G4', label: 'G3, other currency only when ≥ ×1.5 cheaper',
        judge: row => {
            const reference = referenceOf(row.market);
            const own = reference && hasEvidence(row) ? Math.exp(reference.logReference) : undefined;
            if (own === undefined) { return own; }
            const rate = tightRates.get(row.currency);
            if (rate === undefined) { return { ratio: row.price / own, estimate: estimateOf(row) }; }
            const yardstick = cheapestMarket(row);
            const switches = yardstick !== undefined && own * rate >= yardstick.cash * MIN_SWITCH_GAP;
            if (!switches) { return { ratio: row.price / own, estimate: estimateOf(row) }; }
            return { ratio: row.value / yardstick.cash, estimate: estimateOf(row) || yardstick.market.shops < minShops };
        },
    },
];

/**
 * The item's cheapest market in a tight currency, thin ones included (their reference leans on the graph)
 * @param row - Offer
 * @returns The market and its reference in emeralds
 */
function cheapestMarket(row: Row): { readonly market: Market; readonly cash: number } | undefined {
    let cheapest: { readonly market: Market; readonly cash: number } | undefined;
    for (const market of marketsByItem.get(row.item) ?? []) {
        const rate = tightRates.get(market.cost);
        const reference = referenceOf(market)?.logReference;
        if (rate === undefined || reference === undefined) { continue; }
        const cash = Math.exp(reference) * rate;
        if (!cheapest || cash < cheapest.cash) { cheapest = { market, cash }; }
    }
    return cheapest;
}

// ---------------------------------------------------------------------------
// 3. Comparison
// ---------------------------------------------------------------------------

const todayJudge = judges[0];
if (!todayJudge) { throw new Error('No baseline'); }
const today = todayJudge.judge;
const flip = (a: number, b: number): boolean => (a < 0.9 && b > 1.1) || (a > 1.1 && b < 0.9);
const multiItems = [...rowsByItem].filter(([, list]) => new Set(list.map(row => row.currency)).size >= 2);
const stock = (row: Row): number => getRealStock(row.trade) ?? 0;
function bestPerItemMisses(judge: Judge): number {
    return bestPerItemFactors(judge).length;
}
/**
 * How much dearer than the item's cheapest offer the pick is, per missed item
 * @param judge - Strategy
 * @returns Factor (> 1) per item where the pick is not the cheapest in emeralds
 */
function bestPerItemFactors(judge: Judge): number[] {
    const factors: number[] = [];
    for (const [, list] of multiItems) {
        const score = (row: Row): number => judge(row)?.ratio ?? Number.POSITIVE_INFINITY;
        let best: Row | undefined;
        for (const row of list) {
            if (!best || score(row) < score(best) || (score(row) === score(best) && stock(row) > stock(best))) { best = row; }
        }
        const cheapest = Math.min(...list.map(row => row.value));
        if (best && best.value > cheapest * 1.0001) { factors.push(best.value / cheapest); }
    }
    return factors;
}
const top100 = (judge: Judge): Set<Row> => new Set(rows.filter(row => judge(row) && !judge(row)?.estimate)
    .toSorted((a, b) => (judge(a)?.ratio ?? 0) - (judge(b)?.ratio ?? 0)).slice(0, 100));
const topToday = top100(today);
const find = (item: string, describe: string): Row | undefined => rows.find(row => row.item === item
    && `${String(row.trade.resultAmount)} for ${String(row.trade.item1.amount)} ${formatName(row.trade.item1)}` === describe);
const carrotA = find('golden carrot', '16 for 1 Emerald block');
const carrotB = find('golden carrot', '64 for 1 Diamond');
const totem = find('totem of undying', '27 for 4 Diamond');

console.log('## 2. Strategies compared\n');
console.log(`${String(rows.length)} in-stock offers of goods for graph currencies; ${String(multiItems.length)} items in ≥ 2 currencies. Deals: confident (own market ≥ ${String(minShops)} shops) and ≤ ${String(DEALS)}%.\n`);
table(['Strategy', 'Judged', 'of which ≈', 'Flips vs today', 'Deals', 'Best per item picks a dearer offer', 'Top 100 shared with today', 'Golden carrot A / B', 'Totem 27 for 4 Diamond'], judges.map(({ key, label, judge }) => {
    const judged = rows.flatMap(row => {
        const judgement = judge(row);
        return judgement ? [{ row, judgement }] : [];
    });
    const flips = judged.filter(({ row, judgement }) => {
        const now = today(row);
        return now !== undefined && flip(now.ratio, judgement.ratio);
    }).length;
    const deals = judged.filter(({ judgement }) => !judgement.estimate && toPercent(judgement.ratio) <= DEALS).length;
    const shared = [...top100(judge)].filter(row => topToday.has(row)).length;
    const show = (row: Row | undefined): string => (row ? pct(judge(row)?.ratio) : '—');
    return [`${key}: ${label}`, String(judged.length), String(judged.filter(({ judgement }) => judgement.estimate).length), String(flips), String(deals),
        share(bestPerItemMisses(judge), multiItems.length), String(shared), `${show(carrotA)} / ${show(carrotB)}`, show(totem)];
}));

// Calibration: a fair reference puts the typical confident offer near 0 %
const singleMarket = (row: Row): boolean => (marketsByItem.get(row.item)?.length ?? 0) === 1;
console.log('Median Deal % of confident offers: in their own market a typical offer should be near 0%. For items sold in only one currency there is nothing cheaper to compare with, so a cash judgement should be near 0% too.\n');
const groups: readonly { readonly label: string; readonly keep: (row: Row) => boolean }[] = [
    { label: 'Emerald offers, all items', keep: row => row.currency === 'emerald' },
    { label: 'Diamond offers, all items', keep: row => row.currency === 'diamond' },
    { label: 'Diamond offers, items sold only for Diamond', keep: row => row.currency === 'diamond' && singleMarket(row) },
    { label: 'Emerald offers, items sold only for Emerald', keep: row => row.currency === 'emerald' && singleMarket(row) },
    { label: 'Diamond offers, items also sold for Emerald', keep: row => row.currency === 'diamond' && (marketsByItem.get(row.item) ?? []).some(market => market.cost === 'emerald' && market.shops >= minShops) },
];
table(['Offers', ...judges.map(({ key }) => key)], groups.map(({ label, keep }) => [label, ...judges.map(({ judge }) => {
    const ratios = rows.filter(row => keep(row)).flatMap(row => {
        const judgement = judge(row);
        return judgement && !judgement.estimate ? [judgement.ratio] : [];
    });
    return `${pct(median(ratios))} (${String(ratios.length)})`;
})]));

// The one number per item: which currency is the yardstick, in which direction
const g4 = judges.find(({ key }) => key === 'G4')?.judge;
if (g4) {
    const switched = rows.filter(row => {
        const judgement = g4(row);
        const reference = referenceOf(row.market);
        return judgement && reference && Math.abs(Math.log(judgement.ratio) - Math.log(row.price / Math.exp(reference.logReference))) > 1e-9;
    });
    const byDirection = new Map<string, Set<string>>();
    for (const row of switched) {
        const key = `${row.currency} offers judged against a cheaper currency`;
        byDirection.set(key, (byDirection.get(key) ?? new Set()).add(row.item));
    }
    console.log('## 3. G4: which offers get another currency as yardstick\n');
    const missesBy = (key: string): number[] => bestPerItemFactors(judges.find(entry => entry.key === key)?.judge ?? today);
    console.log('Best per item: how much dearer the pick is than the item\'s cheapest offer, where it is not the cheapest:\n');
    table(['Strategy', 'Items', 'Median', 'P90', 'Max', 'Within ×1.5'], ['Today', 'G3', 'G4'].map(key => {
        const factors = missesBy(key);
        return [key, String(factors.length), times(median(factors)), times(quantile(factors, 0.9)), times(Math.max(...factors)), share(factors.filter(factor => factor <= 1.5).length, factors.length)];
    }));
    table(['Offers', 'Offers', 'Items'], [...byDirection].map(([key, items]) => [key, String(switched.filter(row => `${row.currency} offers judged against a cheaper currency` === key).length), String(items.size)]));
    for (const item of ['golden carrot', 'paper']) {
        console.log(`${item.charAt(0).toUpperCase()}${item.slice(1)}, all offers (today → G4):\n`);
        table(['Offer', 'em/unit', 'Today', 'G4'], (rowsByItem.get(item) ?? []).toSorted((a, b) => a.value - b.value).map(row => [
            `${String(row.trade.resultAmount)} for ${String(row.trade.item1.amount)} ${formatName(row.trade.item1)}`, fmt(row.value), pct(today(row)?.ratio), pct(g4(row)?.ratio),
        ]));
    }
}

// The references of the thin markets that matter most: how far the mixed graph moves a one-shop market
const thinMarkets = markets.filter(market => isGoods(market) && market.shops === 1 && (marketsPerItem.get(market.result) ?? 0) >= 2);
const moves = thinMarkets.flatMap(market => {
    const reference = referenceOf(market);
    return reference ? [Math.exp(Math.abs(reference.logReference - market.logPrice))] : [];
});
console.log(`One-shop goods markets of items with other markets: ${String(thinMarkets.length)}. The mixed graph moves their reference from the lone shop's price by ×${fmt(median(moves))} at the median (P90 ×${fmt(quantile(moves, 0.9))}).\n`);
