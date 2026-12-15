/**
 * Pure: the shops and owners the Buying menu suggests (quick-search/shop-menu.ts,
 * a lazy chunk): one per owner and per named shop, ranked by typed text.
 * Apart from shop-filter.ts, which the first render needs, so that this code
 * only loads with the menu (ADR-021).
 *
 * @module search/shop-suggestions
 */

import type { Trade } from '../types.js';
import { textMatchRank } from './query.js';
import type { ShopFilter } from './shop-filter.js';

/** An autocomplete entry that limits results to a shop or an owner */
export interface ShopSuggestion {
    readonly kind: 'shop' | 'owner';
    readonly filter: ShopFilter;
    /** Shop name or owner name */
    readonly label: string;
    /** e.g. "by .aus3z · 12 trades" or "3 shops · 40 trades" */
    readonly detail: string;
    /** In-stock trades it would show */
    readonly trades: number;
}

function plural(count: number, word: string): string {
    return `${count} ${word}${count === 1 ? '' : 's'}`;
}

function locationKey(trade: Readonly<Trade>): string {
    return `${trade.x},${trade.y},${trade.z},${trade.world}`;
}

/**
 * Build shop and owner suggestions from the in-stock trades (the ones the
 * results can show). Shops without a name are only reachable via their owner.
 *
 * @param trades - All trades
 * @returns One suggestion per owner and per named shop
 */
export function collectShopSuggestions(trades: readonly Trade[]): readonly ShopSuggestion[] {
    const owners = new Map<string, { owner: string; locations: Set<string>; trades: number }>();
    const shops = new Map<string, { owner: string; shop: string; trades: number }>();

    for (const trade of trades) {
        if (trade.stock <= 0 || !trade.shopOwner) { continue; }
        const ownerKey = trade.shopOwner.toLowerCase();
        const ownerEntry = owners.get(ownerKey) ?? { owner: trade.shopOwner, locations: new Set<string>(), trades: 0 };
        ownerEntry.locations.add(locationKey(trade));
        ownerEntry.trades++;
        owners.set(ownerKey, ownerEntry);

        if (trade.shopName) {
            const shopKey = `${ownerKey}\u0000${trade.shopName.toLowerCase()}`;
            const shopEntry = shops.get(shopKey) ?? { owner: trade.shopOwner, shop: trade.shopName, trades: 0 };
            shopEntry.trades++;
            shops.set(shopKey, shopEntry);
        }
    }

    return [
        ...[...owners.values()].map((entry): ShopSuggestion => ({
            kind: 'owner',
            filter: { owner: entry.owner },
            label: entry.owner,
            detail: `${plural(entry.locations.size, 'shop')} · ${plural(entry.trades, 'trade')}`,
            trades: entry.trades,
        })),
        ...[...shops.values()].map((entry): ShopSuggestion => ({
            kind: 'shop',
            filter: { owner: entry.owner, shop: entry.shop },
            label: entry.shop,
            detail: `by ${entry.owner} · ${plural(entry.trades, 'trade')}`,
            trades: entry.trades,
        })),
    ];
}

/**
 * {@link collectShopSuggestions}, recomputed only when the trade list changes
 * @returns The suggestions of a trade list
 */
export function createShopSuggestionSource(): (trades: readonly Trade[]) => readonly ShopSuggestion[] {
    let source: { trades: readonly Trade[]; suggestions: readonly ShopSuggestion[] } | undefined;
    return (trades) => {
        if (source?.trades !== trades) { source = { trades, suggestions: collectShopSuggestions(trades) }; }
        return source.suggestions;
    };
}

/**
 * Pick the shop and owner suggestions that best match typed text.
 *
 * Matches rank like item names (prefix, word start, elsewhere). With an
 * equally good match, players come before shops: a player's name is unique,
 * while many shops share a name like "Valuables". A shop name that several
 * owners use is listed once (the one with the most trades) before any repeats,
 * so a common name can't fill every slot.
 *
 * @param suggestions - From {@link collectShopSuggestions}
 * @param query - Typed text
 * @param limit - Maximum suggestions
 * @returns Best matches
 *
 * @example
 * // 'val' → ValeriaShares (player), Valuables (one of 8), Valuables and Services
 */
export function rankShopSuggestions(suggestions: readonly ShopSuggestion[], query: string, limit: number): readonly ShopSuggestion[] {
    const q = query.trim().toLowerCase();
    if (!q) { return []; }
    const sorted = suggestions
        .map(suggestion => ({ suggestion, rank: textMatchRank(suggestion.label.toLowerCase(), q) }))
        .filter(match => match.rank >= 0)
        .toSorted((a, b) => a.rank - b.rank
            || Number(a.suggestion.kind === 'shop') - Number(b.suggestion.kind === 'shop')
            || a.suggestion.label.length - b.suggestion.label.length
            || b.suggestion.trades - a.suggestion.trades
            || a.suggestion.label.localeCompare(b.suggestion.label))
        .map(match => match.suggestion);

    const seenLabels = new Set<string>();
    const first: ShopSuggestion[] = [];
    const repeats: ShopSuggestion[] = [];
    for (const suggestion of sorted) {
        const label = `${suggestion.kind}:${suggestion.label.toLowerCase()}`;
        (seenLabels.has(label) ? repeats : first).push(suggestion);
        seenLabels.add(label);
    }
    return [...first, ...repeats].slice(0, limit);
}
