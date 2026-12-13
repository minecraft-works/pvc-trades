/**
 * Trade Chains: ranking what the search finds (ADR-047)
 *
 * A chain ranks by the value it ends with, less a cost per trade, and a chain
 * that only repeats a better one (the same legs, or most of them, or the
 * same trades through an owner's twin shop) is left out. Pure.
 *
 * @module valuation/chain-ranking
 */

import type { Chain, ChainLeg } from './chain-model.js';

/** A chain sharing this share of its legs with a better one is a variant of it */
const MAX_SHARED_LEGS = 0.5;

/** A chain found, with the signatures of its legs to compare it with others */
export interface ChainCandidate {
    readonly chain: Chain;
    readonly signatures: readonly string[];
    readonly signatureSet: ReadonlySet<string>;
    /** What it ranks by: its end value, less the cost of each trade */
    readonly score: number;
}

/** What a candidate's score is measured against */
export interface ChainScoring {
    /** Emerald value of everything the search started with */
    readonly startValue: number;
    /** What each trade costs, as a share of the chain's value (0.05 = 5%) */
    readonly tradeCost: number;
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

/**
 * A chain as a candidate. Its score is the value it ends with, discounted by
 * the trade cost for every trade: at 5% a trade, ×109 in 20 trades scores
 * ×41 and loses to ×73 in 10 trades (×45).
 * @param chain - Chain
 * @param scoring - The search's start value and trade cost
 * @returns Candidate
 */
export function toChainCandidate(chain: Chain, scoring: ChainScoring): ChainCandidate {
    const signatures = chain.legs.map(leg => legSignature(leg));
    const score = (scoring.startValue + chain.profit) / (1 + scoring.tradeCost) ** chain.legs.length;
    return { chain, signatures, score, signatureSet: new Set(signatures) };
}

/**
 * Whether a chain adds nothing next to a better one: one starts with all the
 * legs of the other, or at least half of its legs are the other's
 * @param candidate - Chain that gains less
 * @param better - Chain kept
 * @returns True if the candidate should be left out
 */
function isVariantOf(candidate: ChainCandidate, better: ChainCandidate): boolean {
    const [shorter, longer] = candidate.signatures.length <= better.signatures.length ? [candidate, better] : [better, candidate];
    if (shorter.signatures.every((signature, index) => longer.signatures[index] === signature)) { return true; }
    const shared = candidate.signatures.filter(signature => better.signatureSet.has(signature)).length;
    return shared / candidate.signatures.length >= MAX_SHARED_LEGS;
}

/**
 * The best chains that are not variants of a better one
 * @param candidates - Chains found
 * @param maxChains - Most chains kept
 * @returns Chains, best score first (fewer legs first on a tie)
 */
export function rankChains(candidates: readonly ChainCandidate[], maxChains: number): readonly ChainCandidate[] {
    const kept: ChainCandidate[] = [];
    const sorted = candidates.toSorted((a, b) => b.score - a.score || a.signatures.length - b.signatures.length);
    for (const candidate of sorted) {
        if (kept.length >= maxChains) { break; }
        if (!kept.some(other => isVariantOf(candidate, other))) { kept.push(candidate); }
    }
    return kept;
}
