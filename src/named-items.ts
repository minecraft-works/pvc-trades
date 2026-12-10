/**
 * Named items: vanilla items whose fixed name makes them something else,
 * the server's and the community's currencies and the claim blocks. They
 * match on item type plus name, so a renamed item of another type is never
 * taken for one. Their name is what they are: they have a lens of their own
 * (search/lenses.ts, ADR-023) and are priced under their name
 * (valuation/item-identity.ts, ADR-018). Pure.
 *
 * @module named-items
 */

/** The lens a named item sits in */
export type NamedItemLens = 'currency' | 'community' | 'claims';

/** A named item that belongs to one lens, whatever its vanilla type says */
interface NamedItemRule {
    readonly lens: NamedItemLens;
    /** Vanilla item ID, lowercase without namespace */
    readonly type: RegExp;
    /** Name without colour codes, lowercase */
    readonly name: RegExp;
}

/**
 * Admin Currency is what the server issues (earned by playing or voting, or
 * from admin shops and the bank); Community Currency is what players and
 * unions issue. Diamonds and emeralds are neither.
 */
const NAMED_ITEMS: readonly NamedItemRule[] = [
    { lens: 'currency', type: /^book$/, name: /playtime certificate|inactivity certificate/ },
    { lens: 'currency', type: /^paper$/, name: /inactivity ticket|bank-?o['’]?-?note|bulk totem voucher/ },
    { lens: 'currency', type: /^diamond$/, name: /votes? (?:certificate|diamond)/ },
    { lens: 'currency', type: /^diamond_block$/, name: /big fat diamond/ },
    { lens: 'currency', type: /^emerald$/, name: /(?:super|hyper|uber)-?emerald|sponsor token/ },
    { lens: 'currency', type: /^amethyst_shard$/, name: /caddozzo/ },
    { lens: 'currency', type: /^light$/, name: /^lux$/ },
    { lens: 'currency', type: /^charcoal$/, name: /nepero|quarry extractor fuel/ },
    { lens: 'currency', type: /^sunflower$/, name: /^event coin$/ },
    { lens: 'currency', type: /^jack_o_lantern$/, name: /trick or treat coin/ },
    { lens: 'currency', type: /^golden_apple$/, name: /notch apple/ },
    { lens: 'currency', type: /^apple$/, name: /(?:youtuber|influencer)'s apple/ },
    { lens: 'currency', type: /^feather$/, name: /writer's quill/ },
    { lens: 'currency', type: /^(?:flint|lime_wool)$/, name: /^voucher credits/ },
    { lens: 'community', type: /^end_crystal$/, name: /bb coin/ },
    { lens: 'community', type: /^echo_shard$/, name: /^sota$/ },
    { lens: 'community', type: /^heart_of_the_sea$/, name: /llamacoin/ },
    { lens: 'community', type: /^magma_cream$/, name: /gcu coin/ },
    { lens: 'community', type: /^sunflower$/, name: /investigation coin|red eye coin/ },
    // Also ores outside the claim ores: the Chunk Protection Block is copper ore
    { lens: 'claims', type: /_ore$/, name: /protection block|claim block/ },
];

/**
 * Normalize an item ID or shulker content key: "minecraft:HOPPER" and
 * "Redstone torch" become "hopper" and "redstone_torch".
 * @param type - Item type or content key
 * @returns Lowercase vanilla ID without namespace
 */
export function normalizeItemId(type: string): string {
    return type.trim().replace(/^minecraft:/i, '').toLowerCase().replaceAll(/\s+/g, '_');
}

/**
 * The lens a named item belongs to (see NAMED_ITEMS). The name is read
 * without colour codes: "§a§oBank§e§o-§a§oO'§e§o-§a§oNote" is "bank-o'-note".
 * @param name - Item name, or a shulker content key: the key of a named
 *   item is its name, and it carries no type
 * @param type - Vanilla item ID (normalized), or undefined to match any type
 * @returns The lens, or undefined for any other item
 *
 * @example
 * findNamedItemLens('BB Coin', 'end_crystal'); // 'community'
 * findNamedItemLens('BB Coin', 'dirt');        // undefined
 */
export function findNamedItemLens(name: string, type: string | undefined): NamedItemLens | undefined {
    const normalized = name.replaceAll(/§./g, '').replaceAll('_', ' ').trim().toLowerCase();
    if (normalized === '') { return undefined; }
    return NAMED_ITEMS.find(rule => (type === undefined || rule.type.test(type)) && rule.name.test(normalized))?.lens;
}
