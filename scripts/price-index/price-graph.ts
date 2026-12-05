/**
 * Graph price models (ADR-037 draft, investigation only): fit one log value
 * per item and currency from all trades at once, as multilateral price
 * comparisons do (Country-Product-Dummy regression, HodgeRank least squares
 * on a comparison graph). Pure; not used by the app.
 *
 * An edge says "one unit of `result` costs `price` units of `cost`". The
 * models explain log(price) as value(result) − value(cost), with the anchor
 * (Emerald) fixed at 0, by weighted least squares.
 * @module scripts/price-index/price-graph
 */

/** One market between two items: the median price of a (result, cost) pair */
export interface PriceEdge {
    readonly result: string;
    readonly cost: string;
    /** log(cost units per result unit) */
    readonly logPrice: number;
    /** Evidence, e.g. independent shops */
    readonly weight: number;
}

/** Options for {@link fitPotentials} */
export interface PotentialOptions {
    /** Node whose value is fixed at 0 (log emeralds) */
    readonly anchor: string;
    readonly maxIterations?: number;
    readonly tolerance?: number;
}

/**
 * Nodes connected to the anchor through edges
 * @param edges - Edges
 * @param anchor - Start node
 * @returns The anchor's component
 */
export function connectedTo(edges: readonly PriceEdge[], anchor: string): ReadonlySet<string> {
    const neighbours = new Map<string, string[]>();
    for (const edge of edges) {
        neighbours.set(edge.result, [...(neighbours.get(edge.result) ?? []), edge.cost]);
        neighbours.set(edge.cost, [...(neighbours.get(edge.cost) ?? []), edge.result]);
    }
    const seen = new Set([anchor]);
    const queue = [anchor];
    while (queue.length > 0) {
        const node = queue.pop() ?? anchor;
        for (const next of neighbours.get(node) ?? []) {
            if (!seen.has(next)) { seen.add(next); queue.push(next); }
        }
    }
    return seen;
}

/**
 * Weighted least squares potentials on the price graph (HodgeRank's gradient
 * part): minimise Σ weight × (logPrice − v[result] + v[cost])², v[anchor] = 0.
 * Restricted to edges between items CPD-style (result a good, cost a
 * currency) it is the Country-Product-Dummy regression: v[currency] is the
 * currency's price level in goods, v[good] the good's value.
 * Solved by Gauss-Seidel sweeps; nodes not connected to the anchor get no value.
 *
 * @param edges - Markets
 * @param options - Anchor and convergence settings
 * @returns Log value in anchor units per node
 * @example
 * fitPotentials([{ result: 'diamond', cost: 'emerald', logPrice: Math.log(150), weight: 3 }], { anchor: 'emerald' }).get('diamond') // log(150)
 */
export function fitPotentials(edges: readonly PriceEdge[], options: PotentialOptions): ReadonlyMap<string, number> {
    const { anchor, maxIterations = 2000, tolerance = 1e-9 } = options;
    const component = connectedTo(edges, anchor);
    const usable = edges.filter(edge => component.has(edge.result) && edge.result !== edge.cost);
    const incident = new Map<string, PriceEdge[]>();
    for (const edge of usable) {
        incident.set(edge.result, [...(incident.get(edge.result) ?? []), edge]);
        incident.set(edge.cost, [...(incident.get(edge.cost) ?? []), edge]);
    }
    const values = new Map([...component].map(node => [node, 0]));
    for (let sweep = 0; sweep < maxIterations; sweep++) {
        let largestStep = 0;
        for (const [node, list] of incident) {
            if (node === anchor) { continue; }
            const weight = list.reduce((sum, edge) => sum + edge.weight, 0);
            const target = list.reduce((sum, edge) => sum + edge.weight * (edge.result === node
                ? edge.logPrice + (values.get(edge.cost) ?? 0)
                : (values.get(edge.result) ?? 0) - edge.logPrice), 0) / weight;
            largestStep = Math.max(largestStep, Math.abs(target - (values.get(node) ?? 0)));
            values.set(node, target);
        }
        if (largestStep < tolerance) { break; }
    }
    return values;
}

/** Price level of one currency in the slope model */
export interface CurrencyLevel {
    /** log price of a good worth 1 emerald (log emeralds per currency unit is −intercept at slope 1) */
    readonly intercept: number;
    /** How log prices in this currency grow with the good's log value (1: proportional) */
    readonly slope: number;
}

/** Item values and currency levels of {@link fitCurrencySlopes} */
export interface SlopeFit {
    /** Log value of each good in the anchor currency */
    readonly items: ReadonlyMap<string, number>;
    readonly currencies: ReadonlyMap<string, CurrencyLevel>;
}

/** Options for {@link fitCurrencySlopes} */
export interface SlopeOptions {
    readonly anchor: string;
    /** Different goods a currency needs before it gets its own slope (else 1) */
    readonly minItemsForSlope: number;
    readonly slopeBounds: readonly [number, number];
    readonly iterations?: number;
}

interface WeightedPoint {
    readonly x: number;
    readonly y: number;
    readonly weight: number;
}

function weightedLine(points: readonly WeightedPoint[], fixedSlope: number | undefined, bounds: readonly [number, number]): CurrencyLevel {
    const total = points.reduce((sum, point) => sum + point.weight, 0);
    const meanX = points.reduce((sum, point) => sum + point.weight * point.x, 0) / total;
    const meanY = points.reduce((sum, point) => sum + point.weight * point.y, 0) / total;
    const sxx = points.reduce((sum, point) => sum + point.weight * (point.x - meanX) ** 2, 0);
    const sxy = points.reduce((sum, point) => sum + point.weight * (point.x - meanX) * (point.y - meanY), 0);
    const free = sxx > 0 ? sxy / sxx : 1;
    const slope = fixedSlope ?? Math.min(bounds[1], Math.max(bounds[0], free));
    return { slope, intercept: meanY - slope * meanX };
}

/**
 * Country-Product-Dummy with a slope per currency: log price of good i in
 * currency c = intercept_c + slope_c × value_i. A slope below 1 means the
 * currency's prices are compressed: cheap goods relatively dear, dear goods
 * relatively cheap (a coarse currency unit). The anchor has intercept 0 and
 * slope 1. Fitted by alternating weighted least squares.
 *
 * @param edges - Goods (result) priced in currencies (cost)
 * @param options - Anchor, slope evidence and bounds
 * @returns Item values and currency levels
 */
export function fitCurrencySlopes(edges: readonly PriceEdge[], options: SlopeOptions): SlopeFit {
    const { anchor, minItemsForSlope, slopeBounds, iterations = 200 } = options;
    const component = connectedTo(edges, anchor);
    const usable = edges.filter(edge => component.has(edge.result));
    const start = fitPotentials(usable, { anchor });
    const items = new Map(usable.map(edge => [edge.result, start.get(edge.result) ?? 0]));
    const byCurrency = groupEdges(usable, edge => edge.cost);
    const byItem = groupEdges(usable, edge => edge.result);
    const currencies = new Map<string, CurrencyLevel>();
    for (let round = 0; round < iterations; round++) {
        for (const [currency, list] of byCurrency) {
            const points = list.map(edge => ({ x: items.get(edge.result) ?? 0, y: edge.logPrice, weight: edge.weight }));
            const fixed = currency === anchor || points.length < minItemsForSlope ? 1 : undefined;
            const level = weightedLine(points, fixed, slopeBounds);
            currencies.set(currency, currency === anchor ? { intercept: 0, slope: 1 } : level);
        }
        for (const [item, list] of byItem) {
            const value = itemValue(list, currencies);
            if (value !== undefined) { items.set(item, value); }
        }
    }
    return { items, currencies };
}

/**
 * Least-squares value of one good given the currency levels
 * @param list - The good's markets
 * @param currencies - Current currency levels
 * @returns Log value, or undefined without a market in a fitted currency
 */
function itemValue(list: readonly PriceEdge[], currencies: ReadonlyMap<string, CurrencyLevel>): number | undefined {
    let numerator = 0;
    let denominator = 0;
    for (const edge of list) {
        const level = currencies.get(edge.cost);
        if (!level) { continue; }
        numerator += edge.weight * level.slope * (edge.logPrice - level.intercept);
        denominator += edge.weight * level.slope ** 2;
    }
    return denominator > 0 ? numerator / denominator : undefined;
}

function groupEdges(edges: readonly PriceEdge[], keyOf: (edge: PriceEdge) => string): ReadonlyMap<string, readonly PriceEdge[]> {
    const keys = new Set(edges.map(edge => keyOf(edge)));
    return new Map([...keys].map(key => [key, edges.filter(edge => keyOf(edge) === key)]));
}

/** One observed market: the in-stock offers of a (result, cost) pair */
export interface MarketObservation {
    readonly result: string;
    readonly cost: string;
    /** log of the market's median price (cost units per result unit) */
    readonly logPrice: number;
    /** Independent shops (ADR-001) */
    readonly shops: number;
}

/** Reference price of one market from the mixed model */
export interface MarketReference {
    /** log reference price: the market's own median shrunk towards the graph */
    readonly logReference: number;
    /** log price the graph alone gives the market */
    readonly logPredicted: number;
    /** Share of the market's own median in the reference, shops / (shops + shrinkage) */
    readonly ownWeight: number;
}

/** Options for {@link fitMarketReferences} */
export interface MarketReferenceOptions {
    readonly anchor: string;
    /**
     * σ²(one shop's price around its market) / τ²(a market around the graph):
     * the number of shops at which a market's own median and the graph count
     * equally
     */
    readonly shrinkage: number;
}

/**
 * Mixed-effects price graph (Country-Product-Dummy with a random effect per
 * market): log price of a market = value(result) − value(cost) + u, where u
 * is the market's own deviation from the graph. The values are fitted by
 * weighted least squares with weight shops / (1 + shops / shrinkage), the
 * inverse of the market median's variance (so a big market cannot outweigh
 * the rest); u is shrunk by shops / (shops + shrinkage) (its best linear
 * unbiased predictor). A market with many shops keeps its own median, a
 * one-shop market leans on the graph, and every market gets a reference from
 * the same model.
 *
 * @param markets - Observed markets
 * @param options - Anchor and shrinkage
 * @returns Reference per market; markets not connected to the anchor are left out
 * @example
 * fitMarketReferences([{ result: 'bread', cost: 'emerald', logPrice: 0, shops: 9 }], { anchor: 'emerald', shrinkage: 1 })
 */
export function fitMarketReferences(
    markets: readonly MarketObservation[],
    options: MarketReferenceOptions
): ReadonlyMap<MarketObservation, MarketReference> {
    const { anchor, shrinkage } = options;
    const edges = markets.map(market => ({ ...market, weight: market.shops / (1 + market.shops / shrinkage) }));
    const values = fitPotentials(edges, { anchor });
    const references = new Map<MarketObservation, MarketReference>();
    for (const market of markets) {
        const result = values.get(market.result);
        const cost = values.get(market.cost);
        if (result === undefined || cost === undefined) { continue; }
        const logPredicted = result - cost;
        const ownWeight = market.shops / (market.shops + shrinkage);
        references.set(market, { logPredicted, ownWeight, logReference: ownWeight * market.logPrice + (1 - ownWeight) * logPredicted });
    }
    return references;
}
