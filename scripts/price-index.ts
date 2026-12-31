/**
 * Price index investigation (ADR-037 draft): runs the prototype in
 * scripts/price-index/ on `public/data.json` (`npm run fetch-data`) with the
 * app's own pipeline and valuation, and prints the report's tables as
 * Markdown. Reads only local files; changes nothing.
 *
 * Usage: npx tsx scripts/price-index.ts [--item "golden carrot"]
 */
import { QUICK_SEARCH } from '../src/constants/thresholds';
import { formatName } from '../src/formatting';
import { type DeviationResult, isEstimate } from '../src/search/deviation';
import { createDeviationCalculator } from '../src/search/deviation-calculator';
import { getRealStock } from '../src/search/shop-filter';
import type { Trade } from '../src/types';
import { getPairKey, getPairPrice, toBaseUnit } from '../src/valuation/item-identity';
import { reasonablePrice as appMedian } from '../src/valuation/market-price';
import { countIndependentShops } from '../src/valuation/statistics';
import { loadMarket } from './price-index/load-market';
import {
    buildPriceIndex, checkTriangles, compareJudgements, type CurrencyMarket, decompose, type ItemIndex, median, type PricedOffer,
    quantile, type RateEdge, type ShopLocation, verdictOf,
} from './price-index/price-index';

const { config, settings, trades, valuation, rates, countShops } = loadMarket();

const DEALS = QUICK_SEARCH.DEALS_ONLY_MAX_PERCENT;
const minShops = config.analysis.minIndependentShopsPerItem ?? 2;
const focusItems = process.argv.flatMap((argument, i) => (process.argv[i - 1] === '--item' ? [argument.toLowerCase()] : []));
if (focusItems.length === 0) { focusItems.push('golden carrot'); }

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const toPercent = (ratio: number): number => Math.max(-99, Math.min(999, Math.round((ratio - 1) * 100)));
const pct = (ratio: number | undefined): string => {
    if (ratio === undefined) { return '—'; }
    const percent = toPercent(ratio);
    if (percent > 0) { return `+${String(percent)}%`; }
    return percent < 0 ? `−${String(-percent)}%` : '0%';
};
const fmt = (value: number | undefined): string => {
    if (value === undefined) { return '—'; }
    if (value >= 100) { return Math.round(value).toLocaleString('en'); }
    return Number(value.toPrecision(value >= 1 ? 3 : 2)).toString();
};
const times = (value: number | undefined): string => (value === undefined ? '—' : `×${fmt(value)}`);
const share = (part: number, whole: number): string => `${String(part)} (${whole === 0 ? 0 : Math.round((part / whole) * 100)}%)`;
const title = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);
function table(header: readonly string[], rows: readonly (readonly string[])[]): void {
    console.log(`| ${header.join(' | ')} |`);
    console.log(`|${header.map(() => '---').join('|')}|`);
    for (const row of rows) { console.log(`| ${row.join(' | ')} |`); }
    console.log('');
}
function stats(values: readonly number[]): string {
    return `n ${String(values.length)}, P25 ${fmt(quantile(values, 0.25))}, median ${fmt(median(values))}, P75 ${fmt(quantile(values, 0.75))}`;
}

// ---------------------------------------------------------------------------
// The app's own judgement and rates
// ---------------------------------------------------------------------------

const getDeviation = createDeviationCalculator(valuation, settings);
/** Widest buy / sell spread of a currency's emerald rate that still counts as a reliable conversion */
const MAX_SPREAD = 1.5;
const spreadOf = (currency: string): number | undefined => {
    if (currency === 'emerald') { return 1; }
    const quote = valuation.currencies.quote(currency, 'Emerald');
    return quote?.buy === undefined || quote.sell === undefined ? undefined : quote.buy / quote.sell;
};
const tightRates = new Map([...rates].filter(([currency]) => (spreadOf(currency) ?? Number.POSITIVE_INFINITY) <= MAX_SPREAD));

interface Row {
    readonly trade: Trade;
    readonly offer: PricedOffer;
    /** Emerald-equivalents per unit */
    readonly value: number;
    readonly deviation: DeviationResult | undefined;
}

type TradeKind = keyof typeof kinds;
const kinds = { goodsForCurrency: 0, currencyExchange: 0, goodsBoughtByShop: 0, barter: 0, twoItemCost: 0, unpriceable: 0 };
const rows: Row[] = [];
const inStock = trades.filter(trade => trade.stock > 0);
function classify(trade: Trade): TradeKind {
    if (trade.item2) { return 'twoItemCost'; }
    const pair = getPairPrice(trade, settings.blockConversions);
    if (!pair) { return 'unpriceable'; }
    const costIsCurrency = rates.has(pair.costName.toLowerCase());
    const resultIsCurrency = rates.has(pair.resultName.toLowerCase());
    if (costIsCurrency && resultIsCurrency) { return 'currencyExchange'; }
    if (resultIsCurrency) { return 'goodsBoughtByShop'; }
    return costIsCurrency ? 'goodsForCurrency' : 'barter';
}
for (const trade of inStock) {
    const kind = classify(trade);
    kinds[kind]++;
    const pair = getPairPrice(trade, settings.blockConversions);
    const costRate = pair ? rates.get(pair.costName.toLowerCase()) : undefined;
    if (kind !== 'goodsForCurrency' || !pair || costRate === undefined) { continue; }
    const offer: PricedOffer = {
        item: pair.resultName.toLowerCase(),
        currency: pair.costName.toLowerCase(),
        price: pair.price,
        shop: { x: trade.x, y: trade.y, z: trade.z, owner: trade.shopOwner },
    };
    rows.push({ trade, offer, value: pair.price * costRate, deviation: getDeviation(trade) });
}
const index = buildPriceIndex(rows.map(row => row.offer), { rates, minShops, countShops });
const tightIndex = buildPriceIndex(rows.map(row => row.offer), { rates: tightRates, minShops, countShops });

// ---------------------------------------------------------------------------
// 1. Overview
// ---------------------------------------------------------------------------

console.log(`## Data\n\n${String(trades.length)} trades, ${String(inStock.length)} in stock; minIndependentShopsPerItem ${String(minShops)}.\n`);
const judged = inStock.map(trade => getDeviation(trade)).filter((deviation): deviation is DeviationResult => deviation !== undefined);
table(['In-stock trade kind', 'Trades'], [
    ['Good for a graph currency (index applies)', String(kinds.goodsForCurrency)],
    ['Currency for currency (rates, flips)', String(kinds.currencyExchange)],
    ['Shop buys a good for a currency', String(kinds.goodsBoughtByShop)],
    ['Barter (cost is not a graph currency)', String(kinds.barter)],
    ['Two-item cost', String(kinds.twoItemCost)],
    ['Unpriceable or mixed shulker', String(kinds.unpriceable)],
]);
console.log(`Current Deal column: ${String(judged.length)} in-stock trades judged, ${String(judged.filter(d => !isEstimate(d)).length)} same-currency, ${String(judged.filter(d => isEstimate(d)).length)} estimates (≈).\n`);

// ---------------------------------------------------------------------------
// 2. Currency rates
// ---------------------------------------------------------------------------

console.log('## Currency graph\n');
table(['Currency', 'Buy (em)', 'Sell (em)', 'Mid (em)', 'Buy / Sell', 'Via', `Tight (≤ ×${String(MAX_SPREAD)})`], [...rates].map(([currency, rate]) => {
    const quote = currency === 'emerald'
        ? { buy: 1, sell: 1, via: [] }
        : valuation.currencies.quote(currency, 'Emerald');
    return [title(currency), fmt(quote?.buy), fmt(quote?.sell), fmt(rate), times(spreadOf(currency)), quote?.via.join(', ') ?? '', tightRates.has(currency) ? 'yes' : 'no'];
}));

const currencies = [...rates.keys()];
const edges: RateEdge[] = [];
for (const [i, a] of currencies.entries()) {
    for (const b of currencies.slice(i + 1)) {
        const buyPrices = valuation.pairPrices.get(getPairKey(a, b)) ?? [];
        const sellPrices = (valuation.pairPrices.get(getPairKey(b, a)) ?? []).map(entry => ({ ...entry, price: 1 / entry.price }));
        if (buyPrices.length + sellPrices.length === 0) { continue; }
        edges.push({
            from: a, to: b,
            buy: appMedian(buyPrices), sell: appMedian(sellPrices),
            shops: Math.min(...[buyPrices, sellPrices].filter(side => side.length > 0).map(side => countIndependentShops(side, settings))),
        });
    }
}
console.log('### Direct markets between currencies (all in-stock offers, trusted or not)\n');
table(['A in B', 'Buy', 'Sell', 'Buy / Sell', 'Shops (weaker side)'], edges.map(edge => [
    `${title(edge.from)} in ${title(edge.to)}`, fmt(edge.buy), fmt(edge.sell),
    edge.buy === undefined || edge.sell === undefined ? '—' : times(edge.buy / edge.sell), String(edge.shops),
]));
const triangles = checkTriangles(edges);
console.log('### Triangles: A→B→C composed against direct A→C (mid rates)\n');
table(['A → B → C', 'Direct', 'Composed', 'Composed / direct', 'Shops (weakest leg)'], triangles.map(check => [
    check.path.map(title).join(' → '), fmt(check.direct), fmt(check.composed), times(check.factor), String(check.shops),
]));

// Block ↔ base: exchange trades, and goods priced in a block against its base
const selfPairs = [...valuation.pairPrices].filter(([key]) => { const [r, c] = key.split('|', 2); return r === c; });
console.log('### Block ↔ base\n');
table(['Pair (base units)', 'Offers', 'Price per base unit'], selfPairs.map(([key, prices]) => [
    key, String(prices.length), [...new Set(prices.map(entry => fmt(entry.price)))].join(', '),
]));
const blockSplit = new Map<string, { block: number[]; base: number[]; blockShops: ShopLocation[]; baseShops: ShopLocation[] }>();
for (const row of rows) {
    const raw = formatName(row.trade.item1).toLowerCase();
    if (toBaseUnit(raw, 1, settings.blockConversions).name.toLowerCase() !== row.offer.currency) { continue; }
    const isBlock = raw !== row.offer.currency;
    const key = `${row.offer.item}|${row.offer.currency}`;
    const entry = blockSplit.get(key) ?? { block: [], base: [], blockShops: [], baseShops: [] };
    (isBlock ? entry.block : entry.base).push(row.offer.price);
    (isBlock ? entry.blockShops : entry.baseShops).push(row.offer.shop);
    blockSplit.set(key, entry);
}
const blockRatios = new Map<string, number[]>();
for (const [key, entry] of blockSplit) {
    if (countShops(entry.blockShops) < minShops || countShops(entry.baseShops) < minShops) { continue; }
    const currency = key.split('|', 2)[1] ?? '';
    const list = blockRatios.get(currency) ?? [];
    list.push((median(entry.block) ?? 0) / (median(entry.base) ?? 1));
    blockRatios.set(currency, list);
}
console.log('Goods priced both in a block and in its base (each side ≥ minShops): price per base unit, block / base\n');
table(['Currency', 'Items', 'Ratio block / base'], [...blockRatios].map(([currency, ratios]) => [title(currency), String(ratios.length), stats(ratios)]));

// Goods-implied rates against the graph rate
console.log('### Price level of goods against the exchange rate\n');
console.log('Per item with trusted markets in both currencies: implied rate = emerald median / currency median. Premium = graph rate / implied rate (how much dearer goods are in that currency at the exchange rate).\n');
const impliedRows: string[][] = [];
const otherCurrencies = currencies.filter(name => name !== 'emerald');
for (const currency of otherCurrencies) {
    const implied: number[] = [];
    for (const item of index.values()) {
        const em = item.markets.find(market => market.currency === 'emerald' && market.trusted);
        const other = item.markets.find(market => market.currency === currency && market.trusted);
        if (em && other) { implied.push(em.median / other.median); }
    }
    if (implied.length === 0) { continue; }
    const rate = rates.get(currency) ?? 0;
    impliedRows.push([title(currency), String(implied.length), fmt(rate), fmt(median(implied)), `${fmt(quantile(implied, 0.25))}–${fmt(quantile(implied, 0.75))}`, times(rate / (median(implied) ?? 1))]);
}
table(['Currency', 'Items in both', 'Graph rate (em)', 'Implied rate, median', 'Implied IQR', 'Premium'], impliedRows);

// Granularity: is the diamond premium larger for cheap goods? (1 Diamond is the smallest price a diamond shop can ask)
// Bucketing by one market's price alone favours regression to the mean, so bucket by either side and compare
const buckets = [[0, 0.1, '< 0.1 em'], [0.1, 1, '0.1–1 em'], [1, 10, '1–10 em'], [10, 100, '10–100 em'], [100, Number.POSITIVE_INFINITY, '≥ 100 em']] as const;
const premiumBy = (side: 'emerald' | 'diamond'): Map<string, number[]> => {
    const lists = new Map<string, number[]>();
    for (const item of index.values()) {
        const em = item.markets.find(market => market.currency === 'emerald' && market.trusted);
        const diamond = item.markets.find(market => market.currency === 'diamond' && market.trusted);
        const value = side === 'emerald' ? em?.value : diamond?.value;
        const bucket = value === undefined ? undefined : buckets.find(([low, high]) => value >= low && value < high);
        if (em && diamond && bucket) { lists.set(bucket[2], [...(lists.get(bucket[2]) ?? []), diamond.value / em.value]); }
    }
    return lists;
};
const byEmerald = premiumBy('emerald');
const byDiamond = premiumBy('diamond');
const describeSpread = (list: readonly number[]): string => `${times(median(list))} (${times(quantile(list, 0.25))}–${times(quantile(list, 0.75))})`;
console.log('Diamond market / emerald market (items with both trusted), bucketed by the emerald price, and by the diamond price at the exchange rate:\n');
table(['Price per unit (em)', 'By emerald price: items', 'median (IQR)', 'By diamond price: items', 'median (IQR)'], buckets.map(bucket => {
    const label = bucket[2];
    return [label, String(byEmerald.get(label)?.length ?? 0), describeSpread(byEmerald.get(label) ?? []), String(byDiamond.get(label)?.length ?? 0), describeSpread(byDiamond.get(label) ?? [])];
}));
const diamondOffers = rows.filter(row => row.offer.currency === 'diamond');
const oneUnit = diamondOffers.filter(row => row.trade.item1.amount === 1 && !row.trade.item2);
console.log(`Diamond-priced offers of goods: ${String(diamondOffers.length)}; ${share(oneUnit.length, diamondOffers.length)} cost exactly 1 Diamond or 1 Diamond block. Emerald-priced: ${String(rows.filter(row => row.offer.currency === 'emerald').length)}.\n`);

// ---------------------------------------------------------------------------
// 3. Items in several currencies
// ---------------------------------------------------------------------------

const items = [...index.values()];
const multi = items.filter(item => item.markets.length >= 2);
const multiTrusted = items.filter(item => item.markets.filter(market => market.trusted).length >= 2);
console.log('## Items in several currencies\n');
table(['Items with offers of goods for currencies', 'Count'], [
    ['All items', String(items.length)],
    ['In ≥ 2 currencies', share(multi.length, items.length)],
    ['With ≥ 2 trusted currency markets', share(multiTrusted.length, items.length)],
    ['Offers of items in ≥ 2 currencies', share(rows.filter(row => (index.get(row.offer.item)?.markets.length ?? 0) >= 2).length, rows.length)],
    ['Offers of items with ≥ 2 trusted markets at tight rates', share(rows.filter(row => (tightIndex.get(row.offer.item)?.markets.filter(market => market.trusted).length ?? 0) >= 2).length, rows.length)],
]);
const premiums = multiTrusted.flatMap(item => {
    const cheapest = item.cheapestMarket;
    return cheapest ? item.markets.filter(market => market.trusted && market !== cheapest).map(market => market.value / cheapest.value) : [];
});
console.log(`Dearer trusted market against the cheapest trusted market of the same item: ${stats(premiums)}.\n`);
const cheapestCurrency = new Map<string, number>();
for (const item of multiTrusted) {
    const name = item.cheapestMarket?.currency ?? '';
    cheapestCurrency.set(name, (cheapestCurrency.get(name) ?? 0) + 1);
}
table(['Cheapest trusted market (items in ≥ 2)', 'Items'], [...cheapestCurrency].toSorted((a, b) => b[1] - a[1]).map(([name, count]) => [title(name), String(count)]));

// ---------------------------------------------------------------------------
// 4. Candidates
// ---------------------------------------------------------------------------

interface Candidate {
    readonly key: string;
    readonly label: string;
    readonly reference: (item: ItemIndex, row: Row) => number | undefined;
    /** Index to read; the tight-rate index leaves out offers in currencies with a wide spread */
    readonly source?: ReadonlyMap<string, ItemIndex>;
}
const candidates: readonly Candidate[] = [
    { key: 'A', label: 'Pooled median', reference: item => item.pooledMedian },
    { key: 'B', label: 'Pooled P25', reference: item => item.pooledP25 },
    { key: 'C', label: 'Cheapest trusted market', reference: item => item.cheapestMarket?.value },
    { key: 'D', label: 'Median of market medians', reference: item => item.medianOfMarkets },
    { key: 'E', label: 'Existing getValue() (buy+sell, transitive)', reference: (_item, row) => valuation.getValue(row.offer.item) },
    { key: 'C′', label: 'Cheapest trusted market, tight rates only', reference: item => item.cheapestMarket?.value, source: tightIndex },
];
const indexRatio = (candidate: Candidate, row: Row): number | undefined => {
    const source = candidate.source ?? index;
    if (candidate.source && !tightRates.has(row.offer.currency)) { return undefined; }
    const item = source.get(row.offer.item);
    const reference = item ? candidate.reference(item, row) : undefined;
    return reference ? row.value / reference : undefined;
};
const confidentDeal = (row: Row): boolean => row.deviation !== undefined && !isEstimate(row.deviation) && row.deviation.percent <= DEALS;

console.log('## Index candidates against the current Deal column\n');
console.log(`Offers of goods for graph currencies: ${String(rows.length)}. "Flip": one judgement good, the other bad (±10 % neutral band). "Gap": factor between the two ratios. Deals: ≤ ${String(DEALS)}%.\n`);
function scoreCandidate(candidate: Candidate): readonly string[] {
    const judgedRows = rows.flatMap(row => {
        const ratio = indexRatio(candidate, row);
        return ratio === undefined ? [] : [{ row, ratio }];
    });
    const deals = judgedRows.filter(entry => toPercent(entry.ratio) <= DEALS);
    const differences = judgedRows.flatMap(entry => (entry.row.deviation ? [compareJudgements(entry.row.deviation.ratio, entry.ratio)] : []));
    const both = differences.length;
    return [
        `${candidate.key}. ${candidate.label}`, String(judgedRows.length), String(judgedRows.length - both),
        share(differences.filter(difference => difference.flip).length, both),
        share(differences.filter(difference => difference.gap >= 2).length, both),
        share(differences.filter(difference => difference.gap >= 4).length, both),
        String(deals.length), String(deals.filter(entry => confidentDeal(entry.row)).length),
    ];
}
const candidateRows = candidates.map(candidate => scoreCandidate(candidate));
const currentDeals = rows.filter(row => confidentDeal(row)).length;
table(['Candidate', 'Offers judged', 'Gained (no Deal % now)', 'Flips', 'Gap ≥ ×2', 'Gap ≥ ×4', `Deals ≤ ${String(DEALS)}%`, 'of which a current deal'], candidateRows);
console.log(`Current Deals filter on these offers (same-currency only): ${String(currentDeals)}.\n`);

// Robustness: drop the cheapest offer of each item and see how far the index moves
console.log('### Robustness: index moved by dropping the cheapest offer of the item (items in ≥ 2 currencies)\n');
const robustRows: string[][] = [];
for (const candidate of candidates.slice(0, 4)) {
    const moves: number[] = [];
    for (const item of multi) {
        const offers = rows.filter(row => row.offer.item === item.item).toSorted((a, b) => a.value - b.value);
        const without = buildPriceIndex(offers.slice(1).map(row => row.offer), { rates, minShops, countShops }).get(item.item);
        const fakeRow = offers[0];
        if (!fakeRow) { continue; }
        const before = candidate.reference(item, fakeRow);
        const after = without ? candidate.reference(without, fakeRow) : undefined;
        if (before !== undefined && after !== undefined) { moves.push(Math.max(after / before, before / after)); }
    }
    robustRows.push([`${candidate.key}. ${candidate.label}`, String(moves.length), times(median(moves)), times(quantile(moves, 0.9)), share(moves.filter(move => move >= 1.5).length, moves.length)]);
}
table(['Candidate', 'Items', 'Median move', 'P90 move', 'Moves ≥ ×1.5'], robustRows);

// ---------------------------------------------------------------------------
// 5. Largest disagreements (recommended candidate C′)
// ---------------------------------------------------------------------------

const recommended = candidates.find(candidate => candidate.key === 'C′');
if (!recommended) { throw new Error('No candidate C′'); }
const describeOffer = (row: Row): string => `${String(row.trade.resultAmount)} ${row.trade.resultName} for ${String(row.trade.item1.amount)} ${formatName(row.trade.item1)}`;
const marketsOf = (item: ItemIndex | undefined): string => (item?.markets ?? [])
    .map(market => `${title(market.currency)} ${fmt(market.value)}${market.trusted ? '' : '*'} (${String(market.shops)})`).join('; ');
const compared = rows.flatMap(row => {
    const ratio = indexRatio(recommended, row);
    return ratio !== undefined && row.deviation ? [{ row, ratio, difference: compareJudgements(row.deviation.ratio, ratio) }] : [];
}).toSorted((a, b) => b.difference.gap - a.difference.gap);
// One row per item, so one market does not fill the list
const seen = new Set<string>();
const top = compared.filter(entry => !seen.has(entry.row.offer.item) && seen.add(entry.row.offer.item)).slice(0, 10);
console.log('## Largest disagreements (C′, one offer per item)\n');
console.log('Markets: emerald-equivalents per unit (independent shops); * = untrusted.\n');
table(['#', 'Offer', 'em/unit', 'Deal now', 'Index (C′)', 'Gap', 'Markets'], top.map((entry, i) => [
    String(i + 1), describeOffer(entry.row), fmt(entry.row.value), entry.row.deviation?.text ?? '—', pct(entry.ratio), times(entry.difference.gap), marketsOf(index.get(entry.row.offer.item)),
]));

// ---------------------------------------------------------------------------
// 6. Focus items (--item, repeatable; default golden carrot)
// ---------------------------------------------------------------------------

for (const focusItem of focusItems) {
    const focus = index.get(focusItem);
    console.log(`## ${title(focusItem)}\n`);
    console.log(`Markets: ${marketsOf(focus)}. Pooled median ${fmt(focus?.pooledMedian)}, P25 ${fmt(focus?.pooledP25)}, cheapest market ${fmt(focus?.cheapestMarket?.value)}, median of markets ${fmt(focus?.medianOfMarkets)}, getValue ${fmt(valuation.getValue(focusItem))} em.\n`);
    table(['Offer', 'em/unit', 'Deal now', ...candidates.map(candidate => candidate.key), 'Within market × premium'], rows
        .filter(row => row.offer.item === focusItem)
        .toSorted((a, b) => a.value - b.value)
        .map(row => {
            const market = focus?.markets.find(entry => entry.currency === row.offer.currency);
            const parts = market && focus?.cheapestMarket ? decompose(row.value, market, focus.cheapestMarket.value) : undefined;
            return [describeOffer(row), fmt(row.value), row.deviation?.text ?? '—', ...candidates.map(candidate => pct(indexRatio(candidate, row))),
                parts ? `${times(parts.withinMarket)} × ${times(parts.premium)}` : '—'];
        }));
}

// ---------------------------------------------------------------------------
// 7. Interactions
// ---------------------------------------------------------------------------

console.log('## Interactions\n');

// The proposal: C′ where it applies (tight-rate currency, item has a trusted market), the current judgement otherwise
interface Judgement {
    readonly ratio: number;
    /** Not backed by the offer's own trusted market: shown "≈", never a deal or alert */
    readonly estimate: boolean;
}
const ownMarket = (row: Row): CurrencyMarket | undefined => tightIndex.get(row.offer.item)?.markets.find(market => market.currency === row.offer.currency);
const proposed = (row: Row): Judgement | undefined => {
    const ratio = indexRatio(recommended, row);
    if (ratio !== undefined) { return { ratio, estimate: !ownMarket(row)?.trusted }; }
    return row.deviation ? { ratio: row.deviation.ratio, estimate: isEstimate(row.deviation) } : undefined;
};
const current = (row: Row): Judgement | undefined => (row.deviation ? { ratio: row.deviation.ratio, estimate: isEstimate(row.deviation) } : undefined);

// Consistency: where the offer is in its item's cheapest market, C′ must equal the app's same-currency ratio
const withBoth = rows.flatMap(row => {
    const ratio = indexRatio(recommended, row);
    return ratio !== undefined && row.deviation ? [{ row, ratio, deviation: row.deviation }] : [];
});
const moved = withBoth.filter(entry => Math.abs(Math.log(entry.ratio / entry.deviation.ratio)) > 0.01);
const inCheapest = withBoth.filter(entry => ownMarket(entry.row) === tightIndex.get(entry.row.offer.item)?.cheapestMarket);
const mismatches = inCheapest.filter(entry => Math.abs(entry.ratio - entry.deviation.ratio) > 1e-9);
const lower = withBoth.filter(entry => entry.ratio < entry.deviation.ratio * 0.99 && ownMarket(entry.row)?.trusted);
table(['What C′ changes', 'Offers'], [
    ['Judged by C′ (and judged now)', String(withBoth.length)],
    ['In their item\'s cheapest market (C′ = Deal % now)', `${String(inCheapest.length)}; differ from the app: ${String(mismatches.length)}`],
    ['Changed by > 1 %', String(moved.length)],
    ['↳ own market trusted, dearer than the cheapest market', String(moved.filter(entry => ownMarket(entry.row)?.trusted).length)],
    ['↳ own market thin (stays an estimate ≈)', String(moved.filter(entry => !ownMarket(entry.row)?.trusted).length)],
    ['Own market trusted and judged cheaper by C′ than now', String(lower.length)],
]);
const counts = new Map<string, number>();
const verdictLabel = (judgement: Judgement | undefined): string => {
    if (!judgement) { return '—'; }
    return `${judgement.estimate ? '≈' : ''}${verdictOf(judgement.ratio)}`;
};
for (const row of rows) {
    const key = `${verdictLabel(current(row))} → ${verdictLabel(proposed(row))}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
}
console.log('Verdict changes (±10 % neutral band; ≈ = estimate), offers whose verdict changes:\n');
table(['Now → proposed', 'Offers'], [...counts].filter(([key]) => key.split(' → ', 2)[0] !== key.split(' → ', 2)[1]).toSorted((a, b) => b[1] - a[1]).map(([key, count]) => [key, String(count)]));

// Deals filter
const isDeal = (judgement: Judgement | undefined): boolean => judgement !== undefined && !judgement.estimate && toPercent(judgement.ratio) <= DEALS;
const dealsNow = rows.filter(row => isDeal(current(row)));
const dealsProposed = rows.filter(row => isDeal(proposed(row)));
const dropped = dealsNow.filter(row => !dealsProposed.includes(row));
console.log(`Deals filter (≤ ${String(DEALS)}%, no estimates): ${String(dealsNow.length)} now, ${String(dealsProposed.length)} proposed; ${String(dealsProposed.filter(row => !dealsNow.includes(row)).length)} added, ${String(dropped.length)} dropped.\n`);
table(['Deal dropped', 'em/unit', 'Deal now', 'Proposed', 'Markets'], dropped.map(row => [
    describeOffer(row), fmt(row.value), row.deviation?.text ?? '—', pct(proposed(row)?.ratio), marketsOf(index.get(row.offer.item)),
]));

// Best per item: pick by Deal % now and proposed, against the cheapest offer in emerald-equivalents
const stock = (row: Row): number => getRealStock(row.trade) ?? 0;
const pick = (offers: readonly Row[], judge: (row: Row) => Judgement | undefined): Row | undefined => {
    const score = (row: Row): number => judge(row)?.ratio ?? Number.POSITIVE_INFINITY;
    let best: Row | undefined;
    for (const row of offers) {
        if (!best || score(row) < score(best) || (score(row) === score(best) && stock(row) > stock(best))) { best = row; }
    }
    return best;
};
const bestRows: string[][] = [];
for (const [label, judge] of [['Now', current], ['Proposed', proposed]] as const) {
    const dearer: number[] = [];
    for (const item of multi) {
        const offers = rows.filter(row => row.offer.item === item.item);
        const chosen = pick(offers, judge);
        const cheapest = Math.min(...offers.map(row => row.value));
        if (chosen && chosen.value > cheapest * 1.0001) { dearer.push(chosen.value / cheapest); }
    }
    bestRows.push([label, share(dearer.length, multi.length), times(median(dearer)), times(quantile(dearer, 0.9))]);
}
console.log('Best per item, items in ≥ 2 currencies: is the pick the cheapest offer in emerald-equivalents?\n');
table(['Pick by', 'Pick dearer than the cheapest', 'Median factor', 'P90 factor'], bestRows);

// Sort by Deal (confident judgements first): overlap of the 100 best
const best100 = (judge: (row: Row) => Judgement | undefined): Set<Row> => new Set(rows
    .filter(row => judge(row) && !judge(row)?.estimate)
    .toSorted((a, b) => (judge(a)?.ratio ?? 0) - (judge(b)?.ratio ?? 0))
    .slice(0, 100));
const topNow = best100(current);
const topProposed = best100(proposed);
console.log(`Sort by Deal: ${String([...topNow].filter(row => topProposed.has(row)).length)} of the 100 best offers now stay among the 100 best proposed.\n`);
