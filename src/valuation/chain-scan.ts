/**
 * Chain Scan
 *
 * Finds the best trade chains without asking where to start (ADR-047): it
 * searches from every currency a player is likely to hold, at budgets from 1
 * to 64 diamonds' worth, and ranks all chains found by how many times their
 * start they end up worth, less a cost per trade. A currency is a start at a
 * budget when one unit of it fits the budget, so the dear ones (netherite,
 * certificates worth hundreds of diamonds) never are. A chain must gain a
 * couple of diamonds: tiny budgets double easily, but for little. The same
 * route found at several budgets is one card, at its best budget.
 *
 * @module valuation/chain-scan
 */

import { type Chain, type ChainSearchOptions, DEFAULT_TRADE_COST, type Holding, searchChains } from './chains.js';

/** Budgets searched, in diamonds' worth */
const CHAIN_BUDGETS: readonly number[] = [1, 2, 4, 8, 16, 32, 64];

/** Tuning and value lookups for {@link scanChains} */
export interface ChainScanOptions extends Omit<ChainSearchOptions, 'start' | 'minGain' | 'maxChains'> {
    /** Currencies to start from, as the valuation names them */
    readonly currencies: readonly string[];
    /** Emerald value of a diamond, the unit of the budgets and the smallest gain */
    readonly diamondValue: number;
    /** Budgets in diamonds' worth (default {@link CHAIN_BUDGETS}) */
    readonly budgets?: readonly number[];
    /** Smallest profit worth showing, in diamonds (default 2) */
    readonly minProfit?: number;
    /** Most chains returned (default 30) */
    readonly maxChains?: number;
}

/** Progress of a scan */
export interface ChainScanStep {
    /** Searches finished, with a fraction for the one under way */
    readonly searched: number;
    /** Searches in all: one per start and budget */
    readonly total: number;
    /** Best chains so far, best first */
    readonly chains: readonly Chain[];
    readonly done: boolean;
}

const DEFAULT_MIN_PROFIT = 2;
const DEFAULT_MAX_CHAINS = 30;
/** A chain sharing this share of its route with a better one is a variant of it */
const MAX_SHARED_STEPS = 0.5;

/**
 * The starts searched: each currency at each budget it fits, as many units
 * as the budget buys
 * @param options - Currencies, lookups, diamond value and budgets
 * @returns Starts, cheapest budget first
 *
 * @example
 * getChainStarts({ currencies: ['Emerald', 'Diamond'], diamondValue: 160, budgets: [1, 2], ... })
 * // [{ name: 'Emerald', amount: 160 }, { name: 'Diamond', amount: 1 }, { name: 'Emerald', amount: 320 }, { name: 'Diamond', amount: 2 }]
 */
export function getChainStarts(options: Pick<ChainScanOptions, 'currencies' | 'diamondValue' | 'budgets' | 'getValue' | 'getCashValue'>): readonly Holding[] {
    const starts: Holding[] = [];
    for (const budget of options.budgets ?? CHAIN_BUDGETS) {
        const budgetValue = budget * options.diamondValue;
        for (const name of options.currencies) {
            const unit = options.getCashValue(name) ?? options.getValue(name);
            if (unit === undefined || unit <= 0 || unit > budgetValue) { continue; }
            starts.push({ name, amount: Math.floor(budgetValue / unit) });
        }
    }
    return starts;
}

/**
 * What a chain is ranked by: how many times its start it ends up worth, less
 * the cost of each trade
 * @param chain - Chain
 * @param tradeCost - Cost per trade, as a share of the value
 * @returns Discounted multiplier
 */
function scoreChain(chain: Chain, tradeCost: number): number {
    return (chain.startValue + chain.profit) / chain.startValue / (1 + tradeCost) ** chain.legs.length;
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
 * The best chains of several searches, without variants: one route (the same
 * steps at other amounts) or one sharing half its steps with a better chain
 * @param chains - Chains found
 * @param tradeCost - Cost per trade
 * @param maxChains - Most chains kept
 * @returns Chains, best score first
 */
function rankScannedChains(chains: readonly Chain[], tradeCost: number, maxChains: number): readonly Chain[] {
    const sorted = chains.map(chain => ({ chain, score: scoreChain(chain, tradeCost), steps: chain.legs.map(leg => stepKey(leg)) }))
        .toSorted((a, b) => b.score - a.score || b.chain.profit - a.chain.profit);
    const kept: (typeof sorted)[number][] = [];
    for (const candidate of sorted) {
        if (kept.length >= maxChains) { break; }
        const isVariant = kept.some((better) => {
            const shared = candidate.steps.filter(step => better.steps.includes(step)).length;
            return shared / candidate.steps.length >= MAX_SHARED_STEPS;
        });
        if (!isVariant) { kept.push(candidate); }
    }
    return kept.map(entry => entry.chain);
}

/**
 * Search chains from every likely start and budget, one trade per step, and
 * rank them all by multiplier (ADR-047). Each search keeps only chains that
 * gain at least the smallest profit.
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
    const starts = getChainStarts(options);
    const tradeCost = options.tradeCost ?? DEFAULT_TRADE_COST;
    const maxChains = options.maxChains ?? DEFAULT_MAX_CHAINS;
    const minProfit = (options.minProfit ?? DEFAULT_MIN_PROFIT) * options.diamondValue;
    let best: readonly Chain[] = [];
    for (const [index, start] of starts.entries()) {
        const startValue = (options.getCashValue(start.name) ?? options.getValue(start.name) ?? 0) * start.amount;
        const search = searchChains(trades, { ...options, start, maxChains, minGain: startValue > 0 ? minProfit / startValue : 0 });
        for (const step of search) {
            if (step.done) { best = rankScannedChains([...best, ...step.chains], tradeCost, maxChains); }
            yield { searched: index + (step.done ? 1 : step.legs / step.maxLegs), total: starts.length, chains: best, done: false };
        }
    }
    yield { searched: starts.length, total: starts.length, chains: best, done: true };
}
