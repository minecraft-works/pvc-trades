/**
 * Links to the Minecraft Wiki for the items of a trade. Pure.
 *
 * The link is built from the item's type, never its custom name, so a renamed
 * item links to the item it is made of. It uses the wiki's "go" search, which
 * jumps straight to the page of the closest title (case and redirects
 * included) and lists results when there is none.
 *
 * @module wiki-link
 */

import { formatName } from './formatting.js';
import type { Item, Trade } from './types.js';

const WIKI_SEARCH_URL = 'https://minecraft.wiki/w/Special:Search';

/**
 * Whether a type looks like a Material name such as `DARK_OAK_SAPLING`; anything else is not a vanilla item
 * @param type - Item type
 * @returns True for a material name
 */
function isMaterialType(type: string): boolean {
    return /^[A-Z][A-Z0-9_]*$/.test(type);
}

/** A link to the wiki page of an item */
export interface WikiLink {
    /** The item's type name, e.g. "Dark oak sapling" */
    readonly name: string;
    readonly url: string;
}

/**
 * Link to the wiki page of an item
 * @param item - Item to look up
 * @returns The link, or undefined when the item's type is not a vanilla material
 */
export function getWikiLink(item: Readonly<Item>): WikiLink | undefined {
    if (!isMaterialType(item.type)) { return undefined; }
    const search = new URLSearchParams({ search: item.type.replaceAll('_', ' ').toLowerCase(), go: 'Go' });
    return { name: formatName({ ...item, name: '' }), url: `${WIKI_SEARCH_URL}?${search.toString()}` };
}

/**
 * Wiki links for what a trade sells and what it costs
 * @param trade - Trade whose items to link
 * @returns One link per distinct item type, the sold item first
 */
export function getTradeWikiLinks(trade: Readonly<Trade>): readonly WikiLink[] {
    const items = [trade.resultItem, trade.item1, trade.item2].filter(item => item !== undefined);
    const distinct = items.filter((item, index) => items.findIndex(other => other.type === item.type) === index);
    return distinct.flatMap((item) => {
        const link = getWikiLink(item);
        return link ? [link] : [];
    });
}
