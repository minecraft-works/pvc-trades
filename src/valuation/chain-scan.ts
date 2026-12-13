/**
 * Chain Scan
 *
 * Finds the best trade chains without asking where to start (ADR-047): it
 * searches from every currency a player is likely to hold, at budgets from 1
 * to 64 diamonds' worth, and ranks all chains found by their profit. A chain
 * needs only what its first trade spends, so a budget is the most it may
 * take: budgets about half apart cover every amount in between. A currency
 * worth more than the largest budget (netherite, playtime certificates) starts
 * from one unit. A chain must gain a couple of diamonds: tiny budgets double
 * easily, but for little. The same route found at several budgets is one
 * card, at its most profitable.
 *
 * @module valuation/chain-scan
 */

import type { Trade } from '../types.js';
import type { Chain, Holding } from './chain-model.js';
import { type ChainSearchOptions, searchChains } from './chains.js';

/** Budgets searched, in diamonds' worth: each about 1.5 times the one before */
const CHAIN_BUDGETS: readonly number[] = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];

/** Tuning and value lookups for {@link scanChains} */
export interface ChainScanOptions extends Omit<ChainSearchOptions, 'start' | 'minGain' | 'maxChains'> {
    /** Currencies to start from, as the valuation names them */
    readonly currencies: readonly string[];
    /** Emerald value of a diamond, the unit of the budgets and the smallest gain */
    readonly diamondValue: number;
    /** Budgets in diamonds' worth (default {@link CHAIN_BUDGETS}) */
    readonly budgets?: readonly number[];
    /** The starts to search, instead of every currency at every budget (a share of a scan split between workers) */
    readonly starts?: readonly Holding[];
    /** Smallest profit worth showing, in diamonds (default 2) */
    readonly minProfit?: number;
    /** Most chains returned (default 30) */
    readonly maxChains?: number;
}

/** Progress of a scan */
export interface ChainScanStep {
    /** Searches finished, with a fraction for the one under way */
    readonly searched: number;
    /** Searches in all: one per start */
    readonly total: number;
    /** Most profitable chains so far, most first */
    readonly chains: readonly Chain[];
    readonly done: boolean;
}

/** A chain as a worker posts it: each leg's trade is its index in the trades the worker was sent */
export type WireChain = Omit<Chain, 'legs'> & { readonly legs: readonly (Omit<Chain['legs'][number], 'trade'> & { readonly trade: number })[] };

const DEFAULT_MIN_PROFIT = 2;
const DEFAULT_MAX_CHAINS = 30;
/** A chain sharing this share of its route with a better one is a variant of it */
const MAX_SHARED_STEPS = 0.5;

/**
 * The starts searched: each currency at each budget, as many units as the
 * budget buys when that is worth at least a diamond, and one unit of a
 * currency worth more than every budget
 * @param options - Currencies, lookups, diamond value and budgets
 * @returns Starts, cheapest budget first, each once
 *
 * @example
 * getChainStarts({ currencies: ['Emerald', 'Diamond'], diamondValue: 160, budgets: [1, 2], ... })
 * // [{ name: 'Emerald', amount: 160 }, { name: 'Diamond', amount: 1 }, { name: 'Emerald', amount: 320 }, { name: 'Diamond', amount: 2 }]
 */
export function getChainStarts(options: Pick<ChainScanOptions, 'currencies' | 'diamondValue' | 'budgets' | 'getValue' | 'getCashValue'>): readonly Holding[] {
    const budgets = options.budgets ?? CHAIN_BUDGETS;
    const units = options.currencies.flatMap((name) => {
        const unit = options.getCashValue(name) ?? options.getValue(name);
        // Worth at least a diamond at market value, as a diamond itself is
        const worth = options.getValue(name) ?? unit;
        return unit !== undefined && unit > 0 && worth !== undefined ? [{ name, unit, worth }] : [];
    });
    const starts = new Map<string, Holding>();
    const add = (name: string, amount: number): void => {
        const key = `${name.toLowerCase()}|${String(amount)}`;
        if (!starts.has(key)) { starts.set(key, { name, amount }); }
    };
    for (const budget of budgets) {
        for (const { name, unit, worth } of units) {
            const amount = Math.floor(budget * options.diamondValue / unit);
            if (amount >= 1 && amount * worth >= options.diamondValue) { add(name, amount); }
        }
    }
    const largest = Math.max(...budgets) * options.diamondValue;
    for (const { name, unit } of units) {
        if (unit > largest) { add(name, 1); }
    }
    return [...starts.values()];
}

/**
 * A step of a route, whatever the amounts: the owner (or place) and what is swapped
 * @param leg - Step
 * @returns Key
 */
function stepKey(leg: Chain['legs'][number]): string {
    const where = leg.trade.shopOwner?.toLowerCase() ?? `${leg.trade.x},${leg.trade.z},${leg.trade.world}`;
    return `${where}|${leg.paid.name}|${leg.got.name}`;
}

/**
 * The most profitable chains of several searches, without variants: one
 * that starts with the same trade as a more profitable chain (the same
 * opportunity, often with stock for one of them) or shares half its steps
 * with it (the same route at other amounts)
 * @param chains - Chains found
 * @param maxChains - Most chains kept
 * @returns Chains, most profit first (fewer trades first when equal)
 */
function rankScannedChains(chains: readonly Chain[], maxChains: number): readonly Chain[] {
    const sorted = chains.map(chain => ({ chain, steps: chain.legs.map(leg => stepKey(leg)) }))
        .toSorted((a, b) => b.chain.profit - a.chain.profit || a.steps.length - b.steps.length);
    const kept: (typeof sorted)[number][] = [];
    for (const candidate of sorted) {
        if (kept.length >= maxChains) { break; }
        const isVariant = kept.some((better) => {
            if (candidate.steps[0] === better.steps[0]) { return true; }
            const shared = candidate.steps.filter(step => better.steps.includes(step)).length;
            return shared / candidate.steps.length >= MAX_SHARED_STEPS;
        });
        if (!isVariant) { kept.push(candidate); }
    }
    return kept.map(entry => entry.chain);
}

/**
 * The most profitable chains of several scans (each worker's share), without variants
 * @param lists - Each scan's chains
 * @param maxChains - Most chains kept (default 30)
 * @returns Chains, most profit first
 */
export function mergeScannedChains(lists: readonly (readonly Chain[])[], maxChains = DEFAULT_MAX_CHAINS): readonly Chain[] {
    return rankScannedChains(lists.flat(), maxChains);
}

/**
 * Chains as a worker posts them, each trade by its index
 * @param chains - Chains found in the worker's trades
 * @param indexes - Index of each of those trades
 * @returns Chains to post
 */
export function toWireChains(chains: readonly Chain[], indexes: ReadonlyMap<Trade, number>): readonly WireChain[] {
    return chains.map(chain => ({ ...chain, legs: chain.legs.map(leg => ({ ...leg, trade: indexes.get(leg.trade) ?? -1 })) }));
}

/**
 * Chains a worker posted, with the page's own trades again
 * @param chains - Chains posted
 * @param trades - The trades the worker was sent
 * @returns Chains, leaving out any whose trade is unknown
 */
export function fromWireChains(chains: readonly WireChain[], trades: readonly Trade[]): readonly Chain[] {
    return chains.flatMap((chain) => {
        const legs: Chain['legs'][number][] = [];
        for (const leg of chain.legs) {
            const trade = trades[leg.trade];
            if (!trade) { return []; }
            legs.push({ ...leg, trade });
        }
        return [{ ...chain, legs }];
    });
}

/**
 * Search chains from every likely start and budget, one trade per step, and
 * rank them all by profit (ADR-047). Each search keeps only chains that gain
 * at least the smallest profit.
 *
 * @param trades - All trades
 * @param options - Currencies, lookups, diamond value and limits
 * @yields Progress after each trade of each search, with the best chains so far; the last step is `done`
 *
 * @example
 * for (const step of scanChains(trades, { currencies, diamondValue: 160, getValue, getCashValue })) {
 *     showProgress(step.searched / step.total, step.chains);
 * }
 */
export function* scanChains(trades: Parameters<typeof searchChains>[0], options: ChainScanOptions): Generator<ChainScanStep, void, void> {
    const starts = options.starts ?? getChainStarts(options);
    const maxChains = options.maxChains ?? DEFAULT_MAX_CHAINS;
    const minProfit = (options.minProfit ?? DEFAULT_MIN_PROFIT) * options.diamondValue;
    let best: readonly Chain[] = [];
    for (const [index, start] of starts.entries()) {
        const startValue = (options.getCashValue(start.name) ?? options.getValue(start.name) ?? 0) * start.amount;
        const search = searchChains(trades, { ...options, start, maxChains, minGain: startValue > 0 ? minProfit / startValue : 0 });
        for (const step of search) {
            if (step.done) { best = rankScannedChains([...best, ...step.chains], maxChains); }
            yield { searched: index + (step.done ? 1 : step.legs / step.maxLegs), total: starts.length, chains: best, done: false };
        }
    }
    yield { searched: starts.length, total: starts.length, chains: best, done: true };
}
