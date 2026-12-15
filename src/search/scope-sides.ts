/**
 * Pure: the search scope as the field menus read it, one side at a time (its
 * lens, its biome part, and what a lens tile counts). Only the field menus (a
 * lazy chunk) use it, so it stays out of the initial chunk (ADR-021).
 *
 * @module search/scope-sides
 */

import type { Trade } from '../types.js';
import { type Lens, type LensId, paysWithLens, receivesFromLens } from './lenses.js';
import { findLenses, type ScopePart, type SearchScope, type SearchSide } from './scope.js';

/**
 * The lens of one side of the scope.
 * @param scope - Search scope
 * @param side - Buying or Paying
 * @returns Lens ID, if any
 */
export function getScopeLens(scope: SearchScope, side: SearchSide): LensId | undefined {
    return side === 'buy' ? scope.buyLens : scope.payLens;
}

/**
 * The scope part that is one side's biome.
 * @param side - Buying or Paying
 * @returns Scope part to leave out when counting the biomes of that side
 */
export function biomePart(side: SearchSide): ScopePart {
    return side === 'buy' ? 'buyBiome' : 'payBiome';
}

/**
 * The scope part a field's lens counts leave out: on Buying the lens and the
 * excluded lenses, as {@link createLensCountCheck} applies the exclusions per lens
 * @param side - Buying or Paying
 * @returns Scope part for `createSearchMatcher`
 */
export function lensCountPart(side: SearchSide): ScopePart {
    return side === 'buy' ? 'buyLenses' : 'pay';
}

/**
 * What a lens tile counts, with the search without {@link lensCountPart}: a
 * trade in the lens that the search keeps once the lens is picked. Picking a
 * Buying lens includes it again, so its own exclusion does not count; the
 * other excluded lenses do.
 * @param scope - Search scope
 * @param side - Buying or Paying
 * @returns Check for a trade and a lens
 *
 * @example
 * const isCounted = createLensCountCheck({ ...EMPTY_SCOPE, excludedLenses: ['food'] }, 'buy');
 * isCounted(beefForEmeralds, foodLens) // true: picking Food shows it
 */
export function createLensCountCheck(scope: SearchScope, side: SearchSide): (trade: Trade, lens: Lens) => boolean {
    if (side === 'pay') { return paysWithLens; }
    const excluded = findLenses(scope.excludedLenses);
    return (trade, lens) => receivesFromLens(trade, lens) && !excluded.some(other => other.id !== lens.id && receivesFromLens(trade, other));
}
