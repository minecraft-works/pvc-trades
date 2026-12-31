/**
 * Graph price index investigation (ADR-037 draft): fits multilateral price
 * models (Country-Product-Dummy, least squares on the whole trade graph, CPD
 * with a slope per currency) to `public/data.json` and compares how well they
 * predict a market they did not see with today's exchange-rate conversion.
 * Prints Markdown. Reads only local files; changes nothing.
 *
 * Usage: npx tsx scripts/price-graph.ts [--item "golden carrot"]
 */
import { isEstimate } from '../src/search/deviation';
import { createDeviationCalculator } from '../src/search/deviation-calculator';
import { getPairPrice } from '../src/valuation/item-identity';
import { reasonablePrice as appMedian } from '../src/valuation/market-price';
import { countIndependentShops } from '../src/valuation/statistics';
import { loadMarket } from './price-index/load-market';
import { fitCurrencySlopes, fitPotentials, type PriceEdge, type SlopeFit } from './price-index/price-graph';
import { median, quantile } from './price-index/price-index';

const { config, settings, trades, valuation, rates } = loadMarket();
const minShops = config.analysis.minIndependentShopsPerItem ?? 2;
const focusItems = process.argv.flatMap((argument, i) => (process.argv[i - 1] === '--item' ? [argument.toLowerCase()] : []));
if (focusItems.length === 0) { focusItems.push('golden carrot', 'totem of undying'); }
/** Shops beyond this add no weight, so one busy market cannot drown the rest */
const MAX_WEIGHT = 5;
/** Weight factor for currency-for-currency markets in the "exchange-anchored" graph */
const EXCHANGE_WEIGHT = 20;
const FOLDS = 5;
const SLOPE_OPTIONS = { anchor: 'emerald', minItemsForSlope: 10, slopeBounds: [0.3, 1.5] as const };

const fmt = (value: number | undefined): string => {
    if (value === undefined || !Number.isFinite(value)) { return '—'; }
    if (value >= 100) { return Math.round(value).toLocaleString('en'); }
    return Number(value.toPrecision(value >= 1 ? 3 : 2)).toString();
};
const times = (value: number | undefined): string => (value === undefined ? '—' : `×${fmt(value)}`);
const title = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);
const share = (part: number, whole: number): string => `${String(part)} (${whole === 0 ? 0 : Math.round((part / whole) * 100)}%)`;
function table(header: readonly string[], rows: readonly (readonly string[])[]): void {
    console.log(`| ${header.join(' | ')} |`);
    console.log(`|${header.map(() => '---').join('|')}|`);
    for (const row of rows) { console.log(`| ${row.join(' | ')} |`); }
    console.log('');
}

// ---------------------------------------------------------------------------
// Edges: one per (result, cost) pair of in-stock single-cost trades, in base units
// ---------------------------------------------------------------------------

type EdgeKind = 'goods' | 'exchange' | 'other';
interface Market extends PriceEdge {
    readonly kind: EdgeKind;
    readonly shops: number;
}
const currencies = new Set(rates.keys());
const markets: Market[] = [];
for (const [key, prices] of valuation.pairPrices) {
    const [result = '', cost = ''] = key.split('|', 2);
    const price = appMedian(prices);
    if (result === cost || price === undefined || price <= 0) { continue; }
    const shops = countIndependentShops(prices, settings);
    const resultIsCurrency = currencies.has(result);
    const costIsCurrency = currencies.has(cost);
    let kind: EdgeKind = 'other';
    if (costIsCurrency) { kind = resultIsCurrency ? 'exchange' : 'goods'; }
    markets.push({ result, cost, kind, shops, logPrice: Math.log(price), weight: Math.min(shops, MAX_WEIGHT) });
}
const goods = markets.filter(market => market.kind === 'goods');
console.log('## Graph\n');
table(['Markets (pairs, in stock)', 'Count', 'Trusted (≥ minShops)'], (['goods', 'exchange', 'other'] as const).map(kind => {
    const list = markets.filter(market => market.kind === kind);
    return [kind, String(list.length), String(list.filter(market => market.shops >= minShops).length)];
}));

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

type Predictor = (item: string, currency: string) => number | undefined;
interface Model {
    readonly key: string;
    readonly label: string;
    /** Fit on training markets, return a log-price predictor */
    readonly fit: (train: readonly Market[]) => Predictor;
}

function exchangeRateModel(pick: (values: readonly number[]) => number | undefined): (train: readonly Market[]) => Predictor {
    return train => {
        const values = new Map<string, number[]>();
        for (const market of train) {
            const rate = rates.get(market.cost);
            if (market.kind !== 'goods' || market.shops < minShops || rate === undefined) { continue; }
            values.set(market.result, [...(values.get(market.result) ?? []), Math.exp(market.logPrice) * rate]);
        }
        return (item, currency) => {
            const value = pick(values.get(item) ?? []);
            const rate = rates.get(currency);
            return value === undefined || rate === undefined ? undefined : Math.log(value / rate);
        };
    };
}
function potentialModel(select: (market: Market) => number): (train: readonly Market[]) => Predictor {
    return train => {
        const edges = train.flatMap(market => {
            const weight = select(market);
            return weight > 0 ? [{ ...market, weight }] : [];
        });
        const values = fitPotentials(edges, { anchor: 'emerald' });
        return (item, currency) => {
            const itemValue = values.get(item);
            const currencyValue = values.get(currency);
            return itemValue === undefined || currencyValue === undefined ? undefined : itemValue - currencyValue;
        };
    };
}
function slopePredictor(fit: SlopeFit): Predictor {
    return (item, currency) => {
        const value = fit.items.get(item);
        const level = fit.currencies.get(currency);
        return value === undefined || level === undefined ? undefined : level.intercept + level.slope * value;
    };
}

const models: readonly Model[] = [
    { key: 'X', label: 'Today: other markets at the exchange rate (median)', fit: exchangeRateModel(values => median(values)) },
    { key: 'X-min', label: 'Cheapest other market at the exchange rate (C′ idea)', fit: exchangeRateModel(values => (values.length > 0 ? Math.min(...values) : undefined)) },
    { key: 'CPD', label: 'Country-Product-Dummy (goods for currencies)', fit: potentialModel(market => (market.kind === 'goods' ? market.weight : 0)) },
    { key: 'Graph', label: 'Least squares on all trades (HodgeRank)', fit: potentialModel(market => market.weight) },
    { key: 'Graph+X', label: 'All trades, exchange markets ×20 weight', fit: potentialModel(market => market.weight * (market.kind === 'exchange' ? EXCHANGE_WEIGHT : 1)) },
    { key: 'CPD-slope', label: 'CPD with a slope per currency', fit: train => slopePredictor(fitCurrencySlopes(train.filter(market => market.kind === 'goods'), SLOPE_OPTIONS)) },
];

// ---------------------------------------------------------------------------
// Cross-validation: hide a trusted goods market, predict its median from the rest
// ---------------------------------------------------------------------------

const trustedByItem = new Map<string, number>();
for (const market of goods) {
    if (market.shops >= minShops) { trustedByItem.set(market.result, (trustedByItem.get(market.result) ?? 0) + 1); }
}
const tests = goods.filter(market => market.shops >= minShops && (trustedByItem.get(market.result) ?? 0) >= 2);
/**
 * Hide each fold of the test markets, fit on the rest, predict the hidden ones
 * @param model - Model to test
 * @returns Predicted log price per hidden market
 */
function crossValidate(model: Model): ReadonlyMap<Market, number> {
    const predicted = new Map<Market, number>();
    for (let fold = 0; fold < FOLDS; fold++) {
        const held = tests.filter((_, i) => i % FOLDS === fold);
        const hidden = new Set(held);
        const predict = model.fit(markets.filter(market => !hidden.has(market)));
        for (const market of held) {
            const value = predict(market.result, market.cost);
            if (value !== undefined) { predicted.set(market, value); }
        }
    }
    return predicted;
}
const predictions = new Map(models.map(model => [model.key, crossValidate(model)]));
const errorsOf = (key: string, keep: (market: Market) => boolean = () => true): number[] => [...(predictions.get(key) ?? [])]
    .filter(([market]) => keep(market))
    .map(([market, predicted]) => Math.exp(Math.abs(market.logPrice - predicted)));
console.log('## Predicting a hidden market\n');
console.log(`${String(tests.length)} trusted goods markets whose item has another trusted market; each is hidden in one of ${String(FOLDS)} folds and its median predicted from everything else. Error: factor between predicted and actual median.\n`);
table(['Model', 'Predicted', 'Median error', 'P75 error', 'Within ×1.5', 'Within ×2', 'Bias (actual / predicted, median)'], models.map(model => {
    const list = errorsOf(model.key);
    const bias = median([...(predictions.get(model.key) ?? [])].map(([market, predicted]) => market.logPrice - predicted));
    return [`${model.key}: ${model.label}`, String(list.length), times(median(list)), times(quantile(list, 0.75)),
        share(list.filter(error => error <= 1.5).length, list.length), share(list.filter(error => error <= 2).length, list.length),
        times(bias === undefined ? undefined : Math.exp(bias))];
}));
console.log('Median error by the hidden market\'s currency:\n');
table(['Currency', 'Markets', 'X', 'CPD', 'Graph', 'CPD-slope'], [...new Set(tests.map(market => market.cost))].map(currency => {
    const inCurrency = (market: Market): boolean => market.cost === currency;
    return [title(currency), String(errorsOf('X', inCurrency).length), ...['X', 'CPD', 'Graph', 'CPD-slope'].map(key => times(median(errorsOf(key, inCurrency))))];
}));

// A thin market simulated: one offer of a market with ≥ 3 shops against the median of its other offers
interface ThinErrors {
    readonly single: readonly number[];
    readonly model: readonly number[];
    readonly blend: readonly number[];
}
function thinMarketErrors(key: string): ThinErrors {
    const single: number[] = [];
    const model: number[] = [];
    const blend: number[] = [];
    const wide = [...(predictions.get(key) ?? [])].filter(([market]) => market.shops >= 3);
    for (const [market, predicted] of wide) {
        const prices = (valuation.pairPrices.get(`${market.result}|${market.cost}`) ?? []).map(entry => entry.price);
        const cases = prices.map((price, i) => ({ price, truth: median(prices.filter((_, other) => other !== i)) ?? price }));
        for (const { price, truth } of cases) {
            const logTruth = Math.log(truth);
            single.push(Math.exp(Math.abs(Math.log(price) - logTruth)));
            model.push(Math.exp(Math.abs(predicted - logTruth)));
            blend.push(Math.exp(Math.abs((Math.log(price) + predicted) / 2 - logTruth)));
        }
    }
    return { single, model, blend };
}
console.log('### A thin market: one shop\'s offer, the model, or both?\n');
console.log('Markets with ≥ 3 independent shops. Truth: the median of the market\'s other offers. "One offer": that offer alone as the market price. Model: the hidden-market prediction above. Blend: geometric mean of the two.\n');
const within2 = (list: readonly number[]): string => share(list.filter(error => error <= 2).length, list.length);
table(['Model', 'Offers', 'One offer: median error', 'Model', 'Blend', 'One offer within ×2', 'Model within ×2', 'Blend within ×2'], ['CPD', 'Graph', 'X'].map(key => {
    const { single, model, blend } = thinMarketErrors(key);
    return [key, String(single.length), times(median(single)), times(median(model)), times(median(blend)), within2(single), within2(model), within2(blend)];
}));

const started = performance.now();
fitPotentials(markets, { anchor: 'emerald' });
console.log(`Fitting the whole graph (${String(markets.length)} markets) takes ${String(Math.round(performance.now() - started))} ms in Node.\n`);

// ---------------------------------------------------------------------------
// Full fit: currency price levels
// ---------------------------------------------------------------------------

const cpd = fitPotentials(goods, { anchor: 'emerald' });
const graph = fitPotentials(markets, { anchor: 'emerald' });
const slopes = fitCurrencySlopes(goods, SLOPE_OPTIONS);
console.log('## Currency price levels (emeralds per currency unit)\n');
console.log('Exchange: the currency graph\'s mid rate. CPD and Graph: one level per currency from goods prices (a purchasing power parity). CPD-slope: the level depends on how dear the good is (implied at a good worth 0.1, 1, 10 and 100 em).\n');
const implied = (currency: string, value: number): number | undefined => {
    const level = slopes.currencies.get(currency);
    return level ? value / Math.exp(level.intercept + level.slope * Math.log(value)) : undefined;
};
table(['Currency', 'Goods markets', 'Exchange', 'CPD', 'Graph', 'Slope', 'at 0.1 em', 'at 1 em', 'at 10 em', 'at 100 em'], [...rates.keys()].map(currency => {
    const cpdValue = cpd.get(currency);
    const graphValue = graph.get(currency);
    return [title(currency), String(goods.filter(market => market.cost === currency).length), fmt(rates.get(currency)),
        fmt(cpdValue === undefined ? undefined : Math.exp(cpdValue)), fmt(graphValue === undefined ? undefined : Math.exp(graphValue)),
        fmt(slopes.currencies.get(currency)?.slope), ...[0.1, 1, 10, 100].map(value => fmt(implied(currency, value)))];
}));

// ---------------------------------------------------------------------------
// Coverage: in-stock offers of goods for currencies
// ---------------------------------------------------------------------------

const getDeviation = createDeviationCalculator(valuation, settings);
const predictSlope = slopePredictor(slopes);
// A model reference only says something when the item has another market than the offer's own pair
const marketsPerItem = new Map<string, number>();
for (const market of markets) {
    for (const node of [market.result, market.cost]) { marketsPerItem.set(node, (marketsPerItem.get(node) ?? 0) + 1); }
}
const coverage = new Map<string, number>();
for (const trade of trades) {
    const pair = trade.stock > 0 ? getPairPrice(trade, settings.blockConversions) : undefined;
    const item = pair?.resultName.toLowerCase();
    const currency = pair?.costName.toLowerCase();
    if (!pair || !item || !currency || !currencies.has(currency) || currencies.has(item)) { continue; }
    const deviation = getDeviation(trade);
    let now = 'none';
    if (deviation) { now = isEstimate(deviation) ? 'estimate ≈' : 'same currency'; }
    const informative = predictSlope(item, currency) !== undefined && (marketsPerItem.get(item) ?? 0) >= 2;
    const key = `${now} → ${informative ? 'model reference from other markets' : 'none (only its own market)'}`;
    coverage.set(key, (coverage.get(key) ?? 0) + 1);
}
console.log('## Coverage of in-stock offers (goods for graph currencies)\n');
table(['Deal % now → CPD-slope', 'Offers'], [...coverage].toSorted((a, b) => b[1] - a[1]).map(([key, count]) => [key, String(count)]));

// ---------------------------------------------------------------------------
// Focus items
// ---------------------------------------------------------------------------

for (const item of focusItems) {
    const value = slopes.items.get(item);
    console.log(`## ${title(item)}\n`);
    console.log(`Index (CPD-slope item value): ${fmt(value === undefined ? undefined : Math.exp(value))} em; CPD: ${fmt(Math.exp(cpd.get(item) ?? Number.NaN))} em.\n`);
    table(['Currency', 'Shops', 'Median (currency)', 'CPD-slope predicts', 'CPD predicts', 'Exchange rate predicts (from the other markets)'], goods
        .filter(market => market.result === item)
        .map(market => {
            const others = goods.filter(other => other.result === item && other !== market && other.shops >= minShops);
            const fromOthers = median(others.map(other => Math.exp(other.logPrice) * (rates.get(other.cost) ?? Number.NaN)));
            const rate = rates.get(market.cost);
            return [title(market.cost), String(market.shops), fmt(Math.exp(market.logPrice)), fmt(Math.exp(predictSlope(item, market.cost) ?? Number.NaN)),
                fmt(Math.exp((cpd.get(item) ?? Number.NaN) - (cpd.get(market.cost) ?? Number.NaN))),
                fmt(fromOthers === undefined || rate === undefined ? undefined : fromOthers / rate)];
        }));
}
