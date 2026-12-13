/**
 * Links to the Minecraft Wiki for the items of a trade, and the items the row
 * menu lists (with the name to search them by). Pure.
 *
 * The link is built from the item's type, never its custom name, so a renamed
 * item links to the item it is made of. It uses the wiki's "go" search, which
 * jumps straight to the page of the closest title (case and redirects
 * included) and lists results when there is none.
 *
 * @module wiki-link
 */

import { CONTEXT_MENU } from './constants/thresholds.js';
import { formatName } from './formatting.js';
import type { Item, ShulkerItem, Trade } from './types.js';
import { getItemName, isFilledShulker, parseShulkerContents } from './valuation/item-names.js';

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
 * Link to the wiki page of something a shulker box holds
 * @param content - One kind of item in the box
 * @returns The link, or undefined when the lore line is no vanilla item (sellers write notes there too)
 */
export function getShulkerContentWikiLink(content: Readonly<ShulkerItem>): WikiLink | undefined {
    return getWikiLink({ type: content.key.toUpperCase().replaceAll(' ', '_'), name: '', amount: content.total });
}

/** An item of a trade, as the row menu lists it */
export interface TradeItemLink {
    /** Name the trade shows the item under, also its exact search, e.g. "Red wool" or "Vote diamond" */
    readonly name: string;
    /** The wiki page of its type; undefined when the type is not a vanilla material */
    readonly wiki: WikiLink | undefined;
}

/**
 * The items of a stack; a filled shulker box gives what is inside it rather
 * than the box, its most plentiful contents first
 * @param item - Item stack
 * @returns The items
 */
function getItemLinks(item: Readonly<Item>): readonly TradeItemLink[] {
    if (isFilledShulker(item)) {
        const contents = parseShulkerContents(item.lore ?? []).items.flatMap((content) => {
            const wiki = getShulkerContentWikiLink(content);
            return wiki ? [{ name: content.name, wiki }] : [];
        });
        if (contents.length > 0) { return contents.slice(0, CONTEXT_MENU.MAX_SHULKER_ITEMS); }
    }
    return [{ name: getItemName(item), wiki: getWikiLink(item) }];
}

/**
 * What a trade sells and what it costs, each with its wiki page
 * @param trade - Trade whose items to list
 * @returns One entry per distinct name, the sold item first; filled shulker boxes give their contents
 */
export function getTradeItemLinks(trade: Readonly<Trade>): readonly TradeItemLink[] {
    const links = [trade.resultItem, trade.item1, trade.item2].flatMap(item => (item ? getItemLinks(item) : []));
    return links.filter((link, index) => links.findIndex(other => other.name.toLowerCase() === link.name.toLowerCase()) === index);
}
