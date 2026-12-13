/**
 * Trade Chains: the model and the trade graph (ADR-047)
 *
 * What a chain is (its legs, start, end and leftovers) and the graph the
 * search walks: every trade that can be a leg, keyed by what it takes. The
 * search itself is in chains.ts, the ranking of what it finds in
 * chain-ranking.ts. Pure.
 *
 * @module valuation/chain-model
 */

import { isTradable } from '../library.js';
import { calculateRouteDistance } from '../routing/route-distance.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from './block-conversions.js';
import { getPairPrice, type PairLot } from './item-identity.js';

/** An amount of one item (valuation name, base units) */
export interface Holding {
    readonly name: string;
    readonly amount: number;
}

/** One shop visit of a chain */
export interface ChainLeg {
    readonly trade: Trade;
    /** How many times to use the trade */
    readonly uses: number;
    /** Everything paid at this shop */
    readonly paid: Holding;
    /** Everything received at this shop */
    readonly got: Holding;
    /** Emerald value gained so far, when this leg ends in a currency */
    readonly gain: number | undefined;
}

/** A profitable sequence of trades from the starting holding to a currency */
export interface Chain {
    /** What the chain needs: the start the search was given, less what its first trade does not spend */
    readonly start: Holding;
    /** Emerald value of the start, as the profit counts it */
    readonly startValue: number;
    readonly legs: readonly ChainLeg[];
    /** What the last leg gives */
    readonly end: Holding;
    /** What later legs did not spend, per item, in the order it was left */
    readonly leftovers: readonly Holding[];
    /** Emerald value gained: the end and the leftover currencies, less the start */
    readonly profit: number;
    /** Overworld-equivalent distance from the first shop through the last */
    readonly distance: number;
}

/** A trade that can be a leg, with what one use takes and gives */
export interface ChainEdge {
    readonly trade: Trade;
    readonly lot: PairLot;
}

/** The trades that can be a leg, by what they take (valuation name, lowercase) */
export type ChainGraph = ReadonlyMap<string, readonly ChainEdge[]>;

/**
 * A trade as a step of a chain, if it can be one: tradable, outside hidden
 * shops, single-cost and swapping one identifiable item for another
 * @param trade - Trade
 * @param blockConversions - Block conversions (valuation settings)
 * @param isHidden - Hidden shops
 * @returns The step, or undefined
 */
function toEdge(
    trade: Trade,
    blockConversions: Readonly<BlockConversions>,
    isHidden: ((trade: Trade) => boolean) | undefined
): ChainEdge | undefined {
    if (!isTradable(trade) || isHidden?.(trade) === true) { return undefined; }
    const lot = getPairPrice(trade, blockConversions);
    if (!lot || lot.costAmount <= 0 || lot.resultName.toLowerCase() === lot.costName.toLowerCase()) { return undefined; }
    return { trade, lot };
}

/**
 * The graph a chain search walks: the tradable (in stock, chest not full),
 * single-cost trades of identifiable items outside hidden shops that turn
 * one item into another, by what they take
 * @param trades - All trades
 * @param blockConversions - Block conversions (valuation settings)
 * @param isHidden - Trades never used as a leg: shops the player hid (ADR-042)
 * @returns Trades by the lowercase valuation name of what they take, in the order given
 */
export function buildChainGraph(
    trades: readonly Trade[],
    blockConversions: Readonly<BlockConversions>,
    isHidden: ((trade: Trade) => boolean) | undefined
): ChainGraph {
    const edges = new Map<string, ChainEdge[]>();
    for (const trade of trades) {
        const edge = toEdge(trade, blockConversions, isHidden);
        if (!edge) { continue; }
        const key = edge.lot.costName.toLowerCase();
        const list = edges.get(key);
        if (list) {
            list.push(edge);
        } else {
            edges.set(key, [edge]);
        }
    }
    return edges;
}

/**
 * The distance a chain's player walks: from its first shop through its last
 * @param legs - Legs in order
 * @returns Overworld-equivalent distance (ADR-008), 0 for one leg
 */
export function getChainDistance(legs: readonly ChainLeg[]): number {
    let distance = 0;
    for (const [index, leg] of legs.entries()) {
        const next = legs[index + 1]?.trade;
        if (next) { distance += calculateRouteDistance(leg.trade.x, leg.trade.z, leg.trade.world, next.x, next.z, next.world); }
    }
    return distance;
}
