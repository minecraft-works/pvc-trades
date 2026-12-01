/**
 * Trade keys: the stable identity of a trade (cart, navigation progress,
 * snapshots, table rows, and the history Worker's new trades: a change of the
 * key needs a `HISTORY_MODEL_VERSION` bump, ADR-034).
 *
 * @module trade-key
 */

/** Item fields that distinguish otherwise identical trades */
interface TradeKeyItem {
    readonly amount: number;
    readonly name?: string | undefined;
    readonly lore?: readonly string[] | undefined;
    readonly enchant?: Readonly<Record<string, number>> | undefined;
}

/** Keys of trade objects calculated elsewhere (the shop data worker, ADR-032), see {@link rememberTradeKeys} */
const knownKeys = new WeakMap<object, string>();

/**
 * Remember the keys of trades whose keys were already calculated (by the shop
 * data worker), so {@link getTradeKey} returns them without hashing again.
 * Trades are immutable, so a remembered key never goes stale.
 * @param trades - Trades
 * @param keys - The key of each trade, in the same order
 *
 * @example
 * rememberTradeKeys(data.trades, data.keys);
 * getTradeKey(data.trades[0]) === data.keys[0]; // true, without hashing
 */
export function rememberTradeKeys(trades: readonly object[], keys: readonly string[]): void {
    for (const [index, trade] of trades.entries()) {
        const key = keys[index];
        if (key !== undefined) { knownKeys.set(trade, key); }
    }
}

/**
 * Short, stable FNV-1a hash (base 36) for compact keys
 * @param text - Text to hash
 * @returns Base-36 hash
 */
function hashString(text: string): string {
    let hash = 0x81_1C_9D_C5;
    for (const char of text) {
        hash ^= char.codePointAt(0) ?? 0;
        hash = Math.imul(hash, 0x01_00_01_93) >>> 0;
    }
    return hash.toString(36);
}

/**
 * What sets an item stack apart beyond its type and amount
 * @param item - Item stack
 * @returns Lore, enchantments and (for those) the name, one per line; empty for a plain item
 */
function itemExtras(item: TradeKeyItem | undefined): string {
    if (!item) { return ''; }
    const enchant = Object.entries(item.enchant ?? {}).map(([key, level]) => `${key}=${level}`).toSorted((a, b) => a.localeCompare(b));
    const extras = [...(item.lore ?? []), ...enchant];
    if (extras.length === 0) { return ''; }
    // A filled shulker box shows its contents, so its name ("mending") is only kept here
    if (item.name) { extras.push(`name=${item.name}`); }
    return extras.join('\n');
}

/**
 * Generate a unique key for a trade based on location, items and amounts.
 * Used for cart persistence, navigation progress, snapshots and row identity.
 *
 * The readable prefix is `x,y,z,world,result,cost`. Amounts and a hash of
 * lore/enchantments are appended when known, so two trades at the same shop
 * that differ only in amount or in shulker contents get different keys.
 *
 * @param trade - Trade with location and item info
 * @param trade.x - X coordinate in Minecraft blocks
 * @param trade.y - Y coordinate (height) in Minecraft blocks
 * @param trade.z - Z coordinate in Minecraft blocks
 * @param trade.world - World name (e.g., 'overworld', 'the_nether')
 * @param trade.costName - Display name of the cost item
 * @param trade.resultName - Display name of the result item
 * @param trade.resultAmount - Amount received (optional)
 * @param trade.resultItem - Received item stack (optional)
 * @param trade.item1 - First cost item stack (optional)
 * @param trade.item2 - Second cost item stack (optional)
 * @returns Unique string key
 *
 * @example
 * getTradeKey(trade) // '100,64,-200,overworld,Diamond,Shulker box|3:1#k2x9f1'
 */
export function getTradeKey(trade: Readonly<{
    x: number; y: number; z: number; world: string; costName: string; resultName: string;
    resultAmount?: number; resultItem?: TradeKeyItem; item1?: TradeKeyItem; item2?: TradeKeyItem | undefined;
}>): string {
    const known = knownKeys.get(trade);
    if (known !== undefined) { return known; }
    const base = `${trade.x},${trade.y},${trade.z},${trade.world},${trade.resultName},${trade.costName}`;
    if (trade.item1 === undefined || trade.resultAmount === undefined) { return base; }

    const amounts = [trade.resultAmount, trade.item1.amount, trade.item2?.amount]
        .filter(amount => amount !== undefined)
        .join(':');
    const extras = [trade.resultItem, trade.item1, trade.item2].map(item => itemExtras(item));
    const hash = extras.some(Boolean) ? `#${hashString(extras.join('\u0000'))}` : '';
    return `${base}|${amounts}${hash}`;
}
