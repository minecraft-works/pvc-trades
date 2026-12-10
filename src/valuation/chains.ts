/**
 * Trade Chains
 *
 * Finds sequences of trades that turn what the player holds into a currency
 * worth more: pay A for B at one shop, B for C at another, and so on, ending
 * in emeralds, diamonds or another currency (ADR-045). Unlike a flip, a chain
 * may cross currencies and go through barter shops. Each leg uses a trade a
 * whole number of times, within its stock; what a leg does not spend is left
 * over.
 *
 * Every possible chain of 20 legs is far too many to try, so the search keeps,
 * after each leg, only the few richest ways to hold each item (a beam search).
 * It runs one leg per step, so the page can show progress in between.
 *
 * @module valuation/chains
 */

import { isTradable } from '../library.js';
import { calculateRouteDistance } from '../routing/route-optimizer.js';
import type { Trade } from '../types.js';
import { isSameShopOrOwner } from './flips.js';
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
    readonly start: Holding;
    /** Emerald value of the start, as the profit counts it */
    readonly startValue: number;
    readonly legs: readonly ChainLeg[];
    /** What the last leg gives */
    readonly end: Holding;
    /** What the legs did not spend, per item, in the order it was left */
    readonly leftovers: readonly Holding[];
    /** Emerald value gained: the end and the leftover currencies, less the start */
    readonly profit: number;
    /** Overworld-equivalent distance from the first shop through the last */
    readonly distance: number;
}

/** Tuning and value lookups for {@link searchChains} */
export interface ChainSearchOptions {
    /** What the player starts with */
    readonly start: Holding;
    /** Emerald value of one unit of an item (its market value), to rank the ways to hold it */
    readonly getValue: (name: string) => number | undefined;
    /**
     * Emeralds a shop pays for one unit of a currency (its sell rate), or
     * undefined for anything that is not a currency with a sell rate. A chain
     * ends in such a currency and keeps the leftovers of one, so its profit
     * can be cashed in.
     */
    readonly getCashValue: (name: string) => number | undefined;
    /** Trades never used as a leg: shops the player hid (ADR-042) */
    readonly isHidden?: ((trade: Trade) => boolean) | undefined;
    /** Most legs per chain (default 20) */
    readonly maxLegs?: number;
    /** Ways to hold each item kept after a leg (default 6) */
    readonly beamWidth?: number;
    /** Most chains returned (default 30) */
    readonly maxChains?: number;
    /** Smallest gain worth showing, as a share of the start's value (default 0.01 = 1%) */
    readonly minGain?: number;
    /**
     * What each trade costs, as a share of the chain's value (default 0.05 =
     * 5%): the trip to the shop. A longer chain only ranks above its own
     * start when its extra trades multiply the value by more than this each.
     */
    readonly tradeCost?: number;
}

/** Progress of a search, after each leg */
export interface ChainSearchStep {
    /** Legs searched so far */
    readonly legs: number;
    readonly maxLegs: number;
    /** Best chains found so far, most profitable first */
    readonly chains: readonly Chain[];
    /** Whether the search has finished (all legs, or no way to go on) */
    readonly done: boolean;
}

interface Edge {
    readonly trade: Trade;
    readonly lot: PairLot;
}

/** One way to hold an item after some legs; the chain so far is its parents */
interface State {
    readonly key: string;
    readonly name: string;
    readonly amount: number;
    /** Emerald value of the leftovers kept (currencies and the start item) */
    readonly banked: number;
    readonly leg: ChainLeg | undefined;
    readonly leftover: Holding | undefined;
    readonly parent: State | undefined;
    /** Used to rank states holding the same item */
    readonly score: number;
}

interface SearchContext {
    readonly options: ChainSearchOptions;
    readonly startKey: string;
    /** Emerald value of one unit of the start item */
    readonly startUnitValue: number;
    readonly startValue: number;
}

const DEFAULT_MAX_LEGS = 20;
const DEFAULT_BEAM_WIDTH = 6;
const DEFAULT_MAX_CHAINS = 30;
const DEFAULT_MIN_GAIN = 0.01;
const DEFAULT_TRADE_COST = 0.05;
/** The search stops once the best chain has not changed for this many legs */
const PATIENCE_LEGS = 4;
/** Scores closer than this are the same (rounding of block and lot sizes) */
const SAME_SCORE = 1e-6;
/** A chain sharing this share of its legs with a better one is a variant of it */
const MAX_SHARED_LEGS = 0.5;

/**
 * A trade as a step of a chain, if it can be one: tradable, outside hidden
 * shops, single-cost and swapping one identifiable item for another
 * @param trade - Trade
 * @param isHidden - Hidden shops
 * @returns The step, or undefined
 */
function toEdge(trade: Trade, isHidden: ChainSearchOptions['isHidden']): Edge | undefined {
    if (!isTradable(trade) || isHidden?.(trade) === true) { return undefined; }
    const lot = getPairPrice(trade);
    if (!lot || lot.costAmount <= 0 || lot.resultName.toLowerCase() === lot.costName.toLowerCase()) { return undefined; }
    return { trade, lot };
}

function collectEdges(trades: readonly Trade[], isHidden: ChainSearchOptions['isHidden']): ReadonlyMap<string, readonly Edge[]> {
    const edges = new Map<string, Edge[]>();
    for (const trade of trades) {
        const edge = toEdge(trade, isHidden);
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
 * Emerald value of leftovers the player can count on: a currency at its sell
 * rate, or the start item at its own value (it is what they had). Anything
 * else counts as lost.
 * @param holding - Leftover
 * @param context - Start and lookups
 * @returns Value, 0 when lost
 */
function keptValue(holding: Holding, context: SearchContext): number {
    if (holding.amount <= 0) { return 0; }
    const cash = context.options.getCashValue(holding.name);
    if (cash !== undefined) { return cash * holding.amount; }
    return holding.name.toLowerCase() === context.startKey ? context.startUnitValue * holding.amount : 0;
}

/**
 * Emerald value gained when holding a currency, or undefined for anything else
 * @param holding - Item held
 * @param banked - Value of the leftovers kept
 * @param context - Start and lookups
 * @returns Gain, possibly negative
 */
function gainAt(holding: Holding, banked: number, context: SearchContext): number | undefined {
    const cash = context.options.getCashValue(holding.name);
    return cash === undefined ? undefined : cash * holding.amount + banked - context.startValue;
}

function usesTrade(state: State, trade: Trade): boolean {
    for (let current: State | undefined = state; current; current = current.parent) {
        if (current.leg?.trade === trade) { return true; }
    }
    return false;
}

/**
 * Selling straight back to the shop or owner just bought from is a flip with oneself
 * @param state - Where the chain is
 * @param edge - The next trade
 * @returns True if the trade gives back what the last leg paid, at the same shop or owner
 */
function undoesLastLeg(state: State, edge: Edge): boolean {
    const last = state.leg;
    return last !== undefined
        && edge.lot.resultName.toLowerCase() === last.paid.name.toLowerCase()
        && isSameShopOrOwner(last.trade, edge.trade);
}

function extend(state: State, edge: Edge, context: SearchContext): State | undefined {
    const uses = Math.min(Math.floor(state.amount / edge.lot.costAmount), edge.trade.stock);
    if (uses < 1 || usesTrade(state, edge.trade) || undoesLastLeg(state, edge)) { return undefined; }

    const paid = { name: edge.lot.costName, amount: uses * edge.lot.costAmount };
    const got = { name: edge.lot.resultName, amount: uses * edge.lot.resultAmount };
    const left = state.amount - paid.amount;
    const leftover = left > 0 ? { name: state.name, amount: left } : undefined;
    const banked = state.banked + (leftover ? keptValue(leftover, context) : 0);
    const gain = gainAt(got, banked, context);
    const value = context.options.getValue(got.name);
    let score = got.amount;
    if (gain !== undefined) {
        score = gain;
    } else if (value !== undefined) {
        score = value * got.amount + banked;
    }
    return {
        banked,
        leftover,
        score,
        parent: state,
        key: got.name.toLowerCase(),
        name: got.name,
        amount: got.amount,
        leg: { trade: edge.trade, uses, paid, got, gain },
    };
}

/**
 * Keep the richest few states per item; states of one item compare by score.
 * A state as rich as one kept is almost always the same chain through a twin
 * shop (one owner, same price), so it is dropped to keep the beam varied.
 * @param beam - States per item
 * @param state - New state
 * @param width - States kept per item
 */
function addToBeam(beam: Map<string, State[]>, state: State, width: number): void {
    const states = beam.get(state.key) ?? [];
    if (states.length >= width && (states.at(-1)?.score ?? 0) >= state.score) { return; }
    if (states.some(other => Math.abs(other.score - state.score) < SAME_SCORE)) { return; }
    const index = states.findIndex(other => other.score < state.score);
    states.splice(index === -1 ? states.length : index, 0, state);
    if (states.length > width) { states.pop(); }
    beam.set(state.key, states);
}

function mergeLeftovers(states: readonly State[]): readonly Holding[] {
    const merged = new Map<string, Holding>();
    for (const state of states) {
        if (!state.leftover) { continue; }
        const key = state.leftover.name.toLowerCase();
        merged.set(key, { name: state.leftover.name, amount: (merged.get(key)?.amount ?? 0) + state.leftover.amount });
    }
    return [...merged.values()];
}

function toChain(state: State, context: SearchContext, profit: number): Chain {
    const path: State[] = [];
    for (let current: State | undefined = state; current?.leg; current = current.parent) { path.unshift(current); }
    const legs = path.flatMap(step => (step.leg ? [step.leg] : []));
    let distance = 0;
    for (const [index, leg] of legs.entries()) {
        const next = legs[index + 1]?.trade;
        if (next) { distance += calculateRouteDistance(leg.trade.x, leg.trade.z, leg.trade.world, next.x, next.z, next.world); }
    }
    const { start } = context.options;
    return {
        start, legs, distance, profit,
        startValue: context.startValue,
        end: { name: state.name, amount: state.amount },
        leftovers: mergeLeftovers(path),
    };
}

/**
 * What a leg does, whichever of an owner's twin shops it is at
 * @param leg - Leg
 * @returns Owner (or place), what is paid and what is received
 */
function legSignature(leg: ChainLeg): string {
    const where = leg.trade.shopOwner?.toLowerCase() ?? `${leg.trade.x},${leg.trade.z},${leg.trade.world}`;
    return `${where}|${leg.paid.amount} ${leg.paid.name}|${leg.got.amount} ${leg.got.name}`;
}

/** A chain found, with the signatures of its legs to compare it with others */
interface Candidate {
    readonly chain: Chain;
    readonly signatures: readonly string[];
    readonly signatureSet: ReadonlySet<string>;
    /** What it ranks by: its end value, less the cost of each trade */
    readonly score: number;
}

/**
 * A chain as a candidate. Its score is the value it ends with, discounted by
 * the trade cost for every trade: at 5% a trade, ×109 in 20 trades scores
 * ×41 and loses to ×73 in 10 trades (×45).
 * @param chain - Chain
 * @param context - Start and options
 * @returns Candidate
 */
function toCandidate(chain: Chain, context: SearchContext): Candidate {
    const signatures = chain.legs.map(leg => legSignature(leg));
    const tradeCost = context.options.tradeCost ?? DEFAULT_TRADE_COST;
    const score = (context.startValue + chain.profit) / (1 + tradeCost) ** chain.legs.length;
    return { chain, signatures, score, signatureSet: new Set(signatures) };
}

/**
 * Whether a chain adds nothing next to a better one: one starts with all the
 * legs of the other, or at least half of its legs are the other's
 * @param candidate - Chain that gains less
 * @param better - Chain kept
 * @returns True if the candidate should be left out
 */
function isVariantOf(candidate: Candidate, better: Candidate): boolean {
    const [shorter, longer] = candidate.signatures.length <= better.signatures.length ? [candidate, better] : [better, candidate];
    if (shorter.signatures.every((signature, index) => longer.signatures[index] === signature)) { return true; }
    const shared = candidate.signatures.filter(signature => better.signatureSet.has(signature)).length;
    return shared / candidate.signatures.length >= MAX_SHARED_LEGS;
}

/**
 * The best chains that are not variants of a better one
 * @param candidates - Chains found
 * @param maxChains - Most chains kept
 * @returns Chains, best score first
 */
function rankChains(candidates: readonly Candidate[], maxChains: number): readonly Candidate[] {
    const kept: Candidate[] = [];
    const sorted = candidates.toSorted((a, b) => b.score - a.score || a.signatures.length - b.signatures.length);
    for (const candidate of sorted) {
        if (kept.length >= maxChains) { break; }
        if (!kept.some(other => isVariantOf(candidate, other))) { kept.push(candidate); }
    }
    return kept;
}

function memoize(lookup: (name: string) => number | undefined): (name: string) => number | undefined {
    const cache = new Map<string, number | undefined>();
    return (name) => {
        if (cache.has(name)) { return cache.get(name); }
        const value = lookup(name);
        cache.set(name, value);
        return value;
    };
}

/**
 * Every way to go one leg further, keeping the richest few per item
 * @param frontier - States after the previous leg
 * @param edges - Trades by what they take, lowercase
 * @param context - Start, lookups and beam width
 * @returns States after this leg
 */
function expand(frontier: readonly State[], edges: ReadonlyMap<string, readonly Edge[]>, context: SearchContext): readonly State[] {
    const width = context.options.beamWidth ?? DEFAULT_BEAM_WIDTH;
    const beam = new Map<string, State[]>();
    for (const state of frontier) {
        for (const edge of edges.get(state.key) ?? []) {
            const next = extend(state, edge, context);
            if (next) { addToBeam(beam, next, width); }
        }
    }
    return [...beam.values()].flat();
}

/**
 * The chains that end at these states with enough gain
 * @param states - States after a leg
 * @param context - Start and lookups
 * @returns Candidates
 */
function findGains(states: readonly State[], context: SearchContext): readonly Candidate[] {
    const minProfit = Math.max(context.startValue * (context.options.minGain ?? DEFAULT_MIN_GAIN), Number.MIN_VALUE);
    return states.flatMap((state) => {
        const profit = state.leg?.gain;
        return profit !== undefined && profit >= minProfit ? [toCandidate(toChain(state, context, profit), context)] : [];
    });
}

/**
 * The search's start: the options with cached lookups and the start's value
 * @param searchOptions - Options as given
 * @returns Context, or undefined when the start has no value
 */
function createContext(searchOptions: ChainSearchOptions): SearchContext | undefined {
    // Currency quotes go through the currency graph: look each item up once
    const options = { ...searchOptions, getValue: memoize(searchOptions.getValue), getCashValue: memoize(searchOptions.getCashValue) };
    const { start } = options;
    const startUnitValue = options.getCashValue(start.name) ?? options.getValue(start.name) ?? 0;
    const startValue = startUnitValue * start.amount;
    if (startValue <= 0 || !Number.isFinite(startValue)) { return undefined; }
    return { options, startUnitValue, startValue, startKey: start.name.toLowerCase() };
}

/**
 * Search, one leg per step, for chains of trades that turn the starting
 * holding into more value in a currency. Only tradable (in stock, chest not
 * full), single-cost trades of identifiable items outside hidden shops are
 * used, each at most once per chain. Chains rank by their end value less a
 * cost per trade, and the search stops once the best chain has not changed
 * for a few trades.
 *
 * @param trades - All trades
 * @param searchOptions - Start, value lookups and limits
 * @yields Progress after each leg, with the best chains so far; the last step is `done`
 *
 * @example
 * for (const step of searchChains(trades, { start: { name: 'Emerald', amount: 64 }, getValue, getCashValue })) {
 *     showProgress(step.legs / step.maxLegs, step.chains);
 * }
 */
export function* searchChains(trades: readonly Trade[], searchOptions: ChainSearchOptions): Generator<ChainSearchStep, void, void> {
    const maxLegs = searchOptions.maxLegs ?? DEFAULT_MAX_LEGS;
    const context = createContext(searchOptions);
    if (!context) {
        yield { maxLegs, legs: 0, chains: [], done: true };
        return;
    }

    const { options } = context;
    const edges = collectEdges(trades, options.isHidden);
    let kept: readonly Candidate[] = [];
    let best: Candidate | undefined;
    let bestSince = 0;
    let frontier: readonly State[] = [{
        name: options.start.name, amount: options.start.amount, key: context.startKey,
        banked: 0, leg: undefined, leftover: undefined, parent: undefined, score: 0,
    }];

    for (let legs = 1; legs <= maxLegs; legs++) {
        frontier = expand(frontier, edges, context);
        // Only the kept chains can stay ahead of later finds, so the rest is dropped
        kept = rankChains([...kept, ...findGains(frontier, context)], options.maxChains ?? DEFAULT_MAX_CHAINS);
        if (kept[0] !== best) {
            best = kept[0];
            bestSince = legs;
        }
        // Each trade costs: once longer chains stop winning, even longer ones rarely will
        const settled = best !== undefined && legs - bestSince >= PATIENCE_LEGS;
        const done = legs === maxLegs || frontier.length === 0 || settled;
        yield { legs, maxLegs, done, chains: kept.map(candidate => candidate.chain) };
        if (done) { return; }
    }
}

/**
 * Items a chain can start from: what some trade accepts as payment and that
 * has an emerald value. Currencies with a sell rate first, then the rest by name.
 *
 * @param trades - All trades
 * @param options - Value lookups and hidden shops
 * @returns Valuation names (base units)
 */
export function getChainStartItems(
    trades: readonly Trade[],
    options: Pick<ChainSearchOptions, 'getValue' | 'getCashValue' | 'isHidden'>
): readonly string[] {
    const isCash = (name: string): boolean => options.getCashValue(name) !== undefined;
    const names = [...collectEdges(trades, options.isHidden).values()]
        .map(edges => edges[0]?.lot.costName)
        .filter((name): name is string => name !== undefined && (isCash(name) || options.getValue(name) !== undefined));
    return names.toSorted((a, b) => Number(isCash(b)) - Number(isCash(a)) || a.localeCompare(b));
}
