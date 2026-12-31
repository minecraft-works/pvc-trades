/**
 * Price graph (ADR-037): one weighted least-squares fit over every in-stock
 * market, so a market with few shops gets a reference price from the rest of
 * the economy. It is a Country-Product-Dummy regression with a random effect
 * per market, the method behind international price comparisons: the log
 * price of a market is value(item) − value(currency) + the market's own
 * deviation, with Emerald fixed at 0.
 *
 * A market's reference is its own median nudged towards the graph by
 * shops / (shops + k): with many shops it is the median, with one shop it
 * still mostly is, and the graph only fills in what the shops do not show.
 * The fit runs in the shop data worker (ADR-032), never on the page.
 *
 * @module valuation/price-graph
 */

import { PRICE_GRAPH } from '../constants/thresholds.js';
import type { PairPrices } from './item-values.js';
import { blendMarketPrice, type MarketPriceMap, reasonablePrice } from './market-price.js';
import { countIndependentShops } from './statistics.js';
import type { ValuationSettings } from './valuation-settings.js';

/** What one unit usually costs in one market (a result|cost pair) */
export interface MarketReference {
    /** Cost units per result unit: the median, nudged towards the price graph */
    readonly price: number;
    /** Independent shops in the market (ADR-001) */
    readonly shops: number;
    /** The graph knows the item from other markets too, so the reference holds more than the market's own offers */
    readonly informed: boolean;
}

/** Reference per pair key (`getPairKey(result, cost)`) */
export type MarketReferences = ReadonlyMap<string, MarketReference>;

/** Options for {@link buildMarketReferences} */
export interface MarketReferenceOptions {
    /** Lowercase valuation name whose value is fixed at 0 (Emerald) */
    readonly anchor: string;
    /** Shops at which a market's median and the graph count equally (`PRICE_GRAPH.SHRINKAGE_SHOPS`) */
    readonly shrinkage?: number;
    /** Valuation settings: the independent-shop count */
    readonly settings: ValuationSettings;
    /** Optional 30-day smoothed historical prices keyed by `result|cost` */
    readonly historyPrices?: MarketPriceMap | undefined;
}

interface Market {
    readonly key: string;
    readonly result: string;
    readonly cost: string;
    readonly price: number;
    readonly shops: number;
}

/** One market as seen from one of its items: the other item and what the market says about this one */
interface Link {
    readonly other: number;
    /** +1 when this item is the result (value = log price + value(cost)), −1 when it is the cost */
    readonly sign: 1 | -1;
    readonly logPrice: number;
    readonly weight: number;
}

/**
 * Reference prices of every market. Pair keys are split at the first "|";
 * markets between a block and its base (same name) keep their own median.
 *
 * @param pairPrices - In-stock prices per (result, cost) pair, in base units
 * @param options - Anchor, shrinkage and settings
 * @returns Reference per pair key
 *
 * @example
 * const references = buildMarketReferences(valuation.pairPrices, { anchor: 'emerald', settings });
 * references.get('golden carrot|diamond') // { price: 0.0625, shops: 6, informed: true }
 */
export function buildMarketReferences(pairPrices: PairPrices, options: MarketReferenceOptions): MarketReferences {
    const shrinkage = options.shrinkage ?? PRICE_GRAPH.SHRINKAGE_SHOPS;
    const markets: Market[] = [];
    for (const [key, prices] of pairPrices) {
        const separator = key.indexOf('|');
        const price = blendMarketPrice(reasonablePrice(prices), options.historyPrices?.get(key));
        if (separator === -1 || price === undefined || price <= 0) { continue; }
        markets.push({ key, price, result: key.slice(0, separator), cost: key.slice(separator + 1), shops: countIndependentShops(prices, options.settings) });
    }
    const linked = markets.filter(market => market.result !== market.cost);
    const { values, degree } = fitValues(linked, options.anchor, shrinkage);

    const references = new Map<string, MarketReference>();
    for (const market of markets) {
        const result = values.get(market.result);
        const cost = values.get(market.cost);
        if (market.result === market.cost || result === undefined || cost === undefined) {
            references.set(market.key, { price: market.price, shops: market.shops, informed: false });
            continue;
        }
        const ownWeight = market.shops / (market.shops + shrinkage);
        const logReference = ownWeight * Math.log(market.price) + (1 - ownWeight) * (result - cost);
        references.set(market.key, { price: Math.exp(logReference), shops: market.shops, informed: (degree.get(market.result) ?? 0) > 1 });
    }
    return references;
}

interface Graph {
    /** Node per item name */
    readonly index: ReadonlyMap<string, number>;
    /** Markets of each node */
    readonly links: readonly (readonly Link[])[];
}

/**
 * Fit a log value per item by Gauss-Seidel sweeps. Each market weighs
 * shops / (1 + shops / k), the inverse variance of its median, so no
 * single market outweighs the rest.
 * @param markets - Markets between different items
 * @param anchor - Item fixed at 0
 * @param shrinkage - k
 * @returns Log value per item connected to the anchor, and how many markets each connected item has
 */
function fitValues(markets: readonly Market[], anchor: string, shrinkage: number): { readonly values: ReadonlyMap<string, number>; readonly degree: ReadonlyMap<string, number> } {
    const { index, links } = buildGraph(markets, shrinkage);
    const start = index.get(anchor);
    if (start === undefined) { return { values: new Map(), degree: new Map() }; }
    const connected = reachable(links, start);
    const value = new Float64Array(links.length);
    for (let sweep = 0; sweep < PRICE_GRAPH.MAX_SWEEPS; sweep++) {
        let largestStep = 0;
        for (const node of connected) {
            if (node === start) { continue; }
            const next = weightedTarget(links[node] ?? [], value);
            largestStep = Math.max(largestStep, Math.abs(next - (value[node] ?? 0)));
            value[node] = next;
        }
        if (largestStep < PRICE_GRAPH.TOLERANCE) { break; }
    }
    return collectValues({ index, links }, connected, value);
}

/**
 * The fitted values and market counts of the items connected to the anchor
 * @param graph - Items and their markets
 * @param connected - Nodes connected to the anchor
 * @param value - Fitted log value per node
 * @returns Log value and number of markets per item name
 */
function collectValues(graph: Graph, connected: ReadonlySet<number>, value: Float64Array): { readonly values: ReadonlyMap<string, number>; readonly degree: ReadonlyMap<string, number> } {
    const values = new Map<string, number>();
    const degree = new Map<string, number>();
    for (const [name, node] of graph.index) {
        if (connected.has(node)) {
            values.set(name, value[node] ?? 0);
            degree.set(name, graph.links[node]?.length ?? 0);
        }
    }
    return { values, degree };
}

/**
 * Number the items and list each one's markets
 * @param markets - Markets between different items
 * @param shrinkage - k, for the weights
 * @returns Node per item and links per node
 */
function buildGraph(markets: readonly Market[], shrinkage: number): Graph {
    const index = new Map<string, number>();
    const links: Link[][] = [];
    const nodeOf = (name: string): number => {
        let node = index.get(name);
        if (node === undefined) {
            node = links.length;
            index.set(name, node);
            links.push([]);
        }
        return node;
    };
    for (const market of markets) {
        const result = nodeOf(market.result);
        const cost = nodeOf(market.cost);
        const logPrice = Math.log(market.price);
        const weight = market.shops / (1 + market.shops / shrinkage);
        links[result]?.push({ logPrice, weight, other: cost, sign: 1 });
        links[cost]?.push({ logPrice, weight, other: result, sign: -1 });
    }
    return { index, links };
}

/**
 * The value each market of an item points to, averaged by weight
 * @param itemLinks - The item's markets
 * @param value - Current log values
 * @returns Weighted mean
 */
function weightedTarget(itemLinks: readonly Link[], value: Float64Array): number {
    let sum = 0;
    let weights = 0;
    for (const link of itemLinks) {
        sum += link.weight * (link.sign === 1 ? link.logPrice + (value[link.other] ?? 0) : (value[link.other] ?? 0) - link.logPrice);
        weights += link.weight;
    }
    return weights > 0 ? sum / weights : 0;
}

/**
 * Nodes reachable from a start node
 * @param links - Links per node
 * @param start - Start node
 * @returns Reachable nodes, the start included
 */
function reachable(links: readonly (readonly Link[])[], start: number): ReadonlySet<number> {
    const seen = new Set([start]);
    const queue = [start];
    for (let node = queue.pop(); node !== undefined; node = queue.pop()) {
        for (const link of links[node] ?? []) {
            if (!seen.has(link.other)) {
                seen.add(link.other);
                queue.push(link.other);
            }
        }
    }
    return seen;
}
