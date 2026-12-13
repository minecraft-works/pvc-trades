/**
 * Flip Groups
 *
 * One owner often has several shops of the same name ("Wood", "Sell Wood"),
 * so the same deal turns up at several pairs of places and its cards read
 * word for word alike (ADR-044). Flips whose story is identical as the player
 * reads it become one group, shown as one card with the number of shop pairs
 * and the nearest pair's distance; "+ Cart" takes that nearest pair.
 *
 * @module valuation/flip-groups
 */

import type { Trade } from '../types.js';
import type { BlockConversions } from './block-conversions.js';
import { describeFlip, type FlipStory, formatFlipAmount, formatFlipStep } from './flip-story.js';
import type { Flip } from './flips.js';

/** Flips with the same story at different places: one card */
export interface FlipGroup {
    /** Same for flips the player cannot tell apart on their cards */
    readonly key: string;
    /** The flip alert's identity of the group (see {@link getFlipIdentity}) */
    readonly identity: string;
    /** The flips, best first */
    readonly flips: readonly Flip[];
    /** The pair of shops closest together: what the card links to and the cart takes */
    readonly nearest: Flip;
    /** The nearest pair's story, which every member tells alike */
    readonly story: FlipStory;
}

/**
 * A shop as its card names it: name and owner. A shop with neither is its place.
 * @param trade - A trade of the shop
 * @returns Shop identity
 */
function getShopIdentity(trade: Readonly<Trade>): string {
    if (trade.shopName === undefined && trade.shopOwner === undefined) {
        return `@${String(trade.x)},${String(trade.y)},${String(trade.z)},${trade.world}`;
    }
    return `${trade.shopName ?? ''}\u0001${trade.shopOwner?.toLowerCase() ?? ''}`;
}

/**
 * The identity of a flip for the flip alert: the two shops by name and owner
 * and what each gives, whichever way round. Neither the place nor the money
 * is in it: the same deal at another pair of same-named shops is the same
 * flip, and so is one whose price or stock moved (ADR-044).
 * @param flip - Flip
 * @returns A key that is equal for the same flip in every data load
 *
 * @example
 * // Wood (by Ann) sells spruce logs for diamonds, Sell Wood (by Ann) buys them
 * getFlipIdentity(flipAtFarm) === getFlipIdentity(flipAtSpawn) // true
 */
export function getFlipIdentity(flip: Flip): string {
    const sides = [
        `${getShopIdentity(flip.buy.trade)}\u0001${flip.item.toLowerCase()}`,
        `${getShopIdentity(flip.sell.trade)}\u0001${flip.currency.toLowerCase()}`,
    ];
    return sides.toSorted((a, b) => a.localeCompare(b)).join('\u0000');
}

/**
 * What a flip's card reads: its identity, the item, every quantity and total
 * @param flip - Flip
 * @param story - Its story
 * @returns Equal for flips whose cards read alike
 */
function getGroupKey(flip: Flip, story: FlipStory): string {
    return [
        getShopIdentity(flip.buy.trade),
        getShopIdentity(flip.sell.trade),
        flip.item,
        flip.currency,
        story.item,
        formatFlipStep(story.buy),
        formatFlipStep(story.sell),
        formatFlipAmount(story.profit),
        String(story.profit.percent),
        String(story.profit.estimated),
        story.leftover ? formatFlipAmount(story.leftover) : '',
    ].join('\u0000');
}

/**
 * Group the flips whose cards would read alike: same item, same buy and sell
 * shop (name and owner), same quantities, totals and profit. Only where they
 * are differs, so they are interchangeable trips. Groups keep the flips'
 * ranking: a group comes where its best flip came.
 *
 * @param flips - Flips, best first (findFlips)
 * @param blockConversions - Block conversions (valuation settings)
 * @returns Groups, best first
 *
 * @example
 * // Ann's "Wood" and "Sell Wood" shops at three places, same lots and stock
 * groupFlips(flips, blockConversions) // [{ flips: [3 flips], nearest: the closest pair, story: … }, …]
 */
export function groupFlips(flips: readonly Flip[], blockConversions: Readonly<BlockConversions>): readonly FlipGroup[] {
    const groups = new Map<string, { flips: Flip[]; nearest: Flip; story: FlipStory }>();
    for (const flip of flips) {
        const story = describeFlip(flip, blockConversions);
        const key = getGroupKey(flip, story);
        const group = groups.get(key);
        if (!group) {
            groups.set(key, { flips: [flip], nearest: flip, story });
            continue;
        }
        group.flips.push(flip);
        if (flip.distance < group.nearest.distance) {
            group.nearest = flip;
            group.story = story;
        }
    }
    return [...groups].map(([key, group]) => ({ key, identity: getFlipIdentity(group.nearest), ...group }));
}
