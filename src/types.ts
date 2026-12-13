/**
 * Shop and trade data: the primitives every part of the app shares. A
 * domain's own types and schemas live with the module that owns them (the
 * config in app-config.ts, a cart line in cart/cart-item.ts, a search result
 * in search/trade-filter.ts, a Deal % in search/deviation.ts, ...).
 *
 * @module types
 */

import * as v from 'valibot';

export interface Item {
    readonly type: string;
    readonly name: string;
    readonly amount: number;
    readonly enchant?: Readonly<Record<string, number>>;
    readonly lore?: readonly string[];
}

export interface ShulkerItem {
    readonly key: string;
    readonly name: string;
    readonly total: number;
}

/** Schema for validating Item from external data (the shop data feed, a saved cart) */
export const ItemSchema = v.looseObject({
    type: v.string(),
    name: v.optional(v.string(), ''),
    amount: v.number()
});

export interface Recipe {
    resultItem: Item;
    item1: Item;
    item2?: Item | undefined;
    stock: number;
}

export interface Shop {
    /** Name tag of the shopkeeper, e.g. "End Item Vendor" */
    shopName?: string | undefined;
    /** Player who owns the shop */
    shopOwner?: string | undefined;
    location: string;
    world: string;
    recipes: Recipe[];
}

/**
 * A real enchantment of a trade's item (not a custom item's glint), labelled
 * by `enchantments.ts` in the shop data worker
 */
export interface TradeEnchantment {
    /** Identifier without `minecraft:`, e.g. `unbreaking` */
    readonly id: string;
    readonly level: number;
    /** As the game shows it, e.g. `Unbreaking III` */
    readonly label: string;
    /** Abbreviated for the trade table, e.g. `Unb III` */
    readonly short: string;
    /** Lowercase name without spaces that the search matches, e.g. `fireprotection` */
    readonly searchName: string;
}

export interface Trade {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
    readonly item1: Item;
    readonly item2?: Item | undefined;
    readonly resultItem: Item;
    readonly stock: number;
    readonly displayStock: number;
    readonly resultText: string;
    readonly costText: string;
    /** Lowercase facts from the result's lore (size, world) that search also matches */
    readonly loreText: string;
    /** Real enchantments of the result, labelled in the shop data worker */
    readonly enchantments?: readonly TradeEnchantment[] | undefined;
    /** Real enchantments of the cost items */
    readonly costEnchantments?: readonly TradeEnchantment[] | undefined;
    readonly shulkerItems: readonly ShulkerItem[] | undefined;
    readonly resultName: string;
    readonly resultAmount: number;
    /** Name the seller gave a filled shulker box ("mending" on a box of books), a bundle or a renamed item */
    readonly resultLabel?: string | undefined;
    /**
     * Type of a renamed sold item, shown before its seller's name (`resultLabel`):
     * "Dirt" for dirt named "Diamond", whose `resultName` (in the trade key) stays "Diamond"
     */
    readonly resultTypeName?: string | undefined;
    readonly costName: string;
    /** Name tag of the shopkeeper, if it has one */
    readonly shopName?: string | undefined;
    /** Player who owns the shop, if known */
    readonly shopOwner?: string | undefined;
    /**
     * The shop's chest is full: what it sells fills every slot, so the game
     * refuses payment. Shown, but left out of prices, deals and alerts (ADR-038)
     */
    readonly chestFull?: boolean | undefined;
}

export interface Coordinates {
    x: number;
    y: number;
    z: number;
}
