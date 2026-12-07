/**
 * Type definitions for the Shop Trade Viewer application
 */

import * as v from 'valibot';

// ============================================================================
// Animation Configuration (for testing)
// ============================================================================

/**
 * Global animation config that can be set by tests.
 * Set `globalThis.__animationsDisabled = true` before page load to disable animations.
 * 
 * @example
 * // In test fixtures:
 * await page.addInitScript(() => { globalThis.__animationsDisabled = true; });
 */
declare global {
     
    var __animationsDisabled: boolean | undefined;
}

/**
 * Check if animations should be disabled (for testing).
 * Respects both test flag and user's `prefers-reduced-motion` preference.
 * @returns True if animations should be suppressed
 */
export function shouldDisableAnimations(): boolean {
    // Check if running in browser environment
    if (!('window' in globalThis)) {
        return false;
    }
    return globalThis.__animationsDisabled === true;
}

// ============================================================================
// Configuration Types
// ============================================================================

const SquaremapConfigSchema = v.object({
    /** Map server base URL; tiles live at `{baseUrl}/tiles/...` */
    baseUrl: v.pipe(v.string(), v.trim(), v.url()),
    playerRefreshMs: v.pipe(v.number(), v.safeInteger(), v.gtValue(0))
});

const AnalysisConfigSchema = v.object({
    shopClusterDistance: v.pipe(v.number(), v.gtValue(0)),
    maxTransitiveIterations: v.pipe(v.number(), v.safeInteger(), v.gtValue(0)),
    minIndependentShops: v.pipe(v.number(), v.safeInteger(), v.gtValue(0)),
    /** Independent shops needed before a non-core item gets a market price (default 2) */
    minIndependentShopsPerItem: v.optional(v.pipe(v.number(), v.safeInteger(), v.gtValue(0)))
});

export const AppConfigSchema = v.object({
    dataUrl: v.pipe(v.string(), v.minLength(1)),
    dataRefreshMs: v.optional(v.pipe(v.number(), v.safeInteger(), v.gtValue(0)), 60_000),
    squaremap: SquaremapConfigSchema,
    analysis: AnalysisConfigSchema,
    /** Price history Worker; unset hides price history (localhost, tests, forks) */
    historyUrl: v.optional(v.pipe(v.string(), v.trim(), v.url())),
    /** Real-user monitoring Worker; unset disables telemetry */
    telemetryUrl: v.optional(v.pipe(v.string(), v.trim(), v.url()))
});

export type AppConfig = v.InferOutput<typeof AppConfigSchema>;

const BlockConversionSchema = v.object({
    base: v.string(),
    multiplier: v.pipe(v.number(), v.gtValue(0)),
    /** False when the block cannot be crafted back into its base (quartz); such blocks stay a separate item */
    reversible: v.optional(v.boolean())
});

export const BlockConversionsSchema = v.record(v.string(), BlockConversionSchema);

export type BlockConversions = v.InferOutput<typeof BlockConversionsSchema>;

// Trade Mapping Rules

export const MappingRuleSchema = v.object({
    item: v.string(),
    originalName: v.optional(v.string()),
    enchant: v.optional(v.record(v.string(), v.number())),
    customName: v.string(),
    lore: v.optional(v.string())
});

export type MappingRule = v.InferOutput<typeof MappingRuleSchema>;

// Item Types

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

export interface ShulkerParseResult {
    items: ShulkerItem[];
    defaultName: string;
    defaultTotal: number;
}

// Shop & Recipe Types

/** Schema for validating Item from external data */
const ItemSchema = v.looseObject({
    type: v.string(),
    name: v.optional(v.string(), ''),
    amount: v.number()
});

const RecipeSchema = v.looseObject({
    resultItem: ItemSchema,
    item1: ItemSchema,
    item2: v.optional(ItemSchema),
    stock: v.number()
});

const ShopSchema = v.looseObject({
    shopName: v.optional(v.string()),
    shopOwner: v.optional(v.string()),
    location: v.string(),
    world: v.string(),
    recipes: v.array(RecipeSchema)
});

/** Schema for validating external shop data JSON */
export const ShopDataSchema = v.object({
    data: v.array(ShopSchema)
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

// ============================================================================
// Trade Types (Processed)
// ============================================================================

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

export interface FilterResult {
    readonly trade: Trade;
    readonly matchResult: boolean;
    readonly matchCost: boolean;
    readonly displayName: string;
    readonly displayAmount: number;
    /** Enchantments of the result the Buying query found (identifiers), shown in full */
    readonly resultEnchantMatches?: readonly string[] | undefined;
    /** Enchantments of the cost items the Paying query found (identifiers), shown in full */
    readonly costEnchantMatches?: readonly string[] | undefined;
}

/** Quick-bar toggles applied on top of the text search */
export interface QuickFilters {
    /** Only trades at least 75% below market */
    readonly dealsOnly: boolean;
    /** Only the cheapest offer for each item */
    readonly bestPerItem: boolean;
    /** Only trades that buy or sell a filled shulker box */
    readonly shulkersOnly: boolean;
    /** Only the new trades: those that appeared in the last 24 hours (ADR-034) */
    readonly newOnly: boolean;
}

/** Limits the results to one player's shops, or to one of their shops */
export interface ShopFilter {
    /** Shop owner (case-insensitive) */
    readonly owner: string;
    /** Shop name; all of the owner's shops when absent */
    readonly shop?: string | undefined;
}

/** Explains an empty result list and offers a way out, e.g. "4 matching trades outside Redstone" */
export interface EmptyResultsHint {
    readonly message: string;
    /** The way out, e.g. "Show all"; none while the reason may still go away by itself (data loading) */
    readonly action?: { readonly label: string; readonly run: () => void };
}

// ============================================================================
// Sort Types
// ============================================================================

export type SortColumn = 
    | 'result-amt' 
    | 'result-name' 
    | 'cost-amt' 
    | 'cost-name' 
    | 'stock' 
    | 'dev'
    | 'distance';

export type SortDirection = 'asc' | 'desc';

export interface Coordinates {
    x: number;
    y: number;
    z: number;
}

// ============================================================================
// Shopping Cart Types
// ============================================================================

export interface CartItem {
    trade: Trade;
    quantity: number;
}

const CartItemSchema = v.object({
    trade: v.looseObject({
        x: v.number(),
        y: v.number(),
        z: v.number(),
        world: v.string(),
        item1: ItemSchema,
        resultItem: ItemSchema,
        stock: v.number(),
        resultName: v.string(),
        costName: v.string()
    }),
    quantity: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
});

export const CartItemArraySchema = v.array(CartItemSchema);

export interface RouteStop {
    type: 'shop' | 'portal';
    x: number;
    y: number;
    z: number;
    world: string;
    /** Overworld-equivalent X coordinate for unified map display (nether coords ×8) */
    displayX: number;
    /** Overworld-equivalent Z coordinate for unified map display (nether coords ×8) */
    displayZ: number;
    /** Whether this stop is in the nether (for visual styling) */
    isNether: boolean;
    cartItem?: CartItem;  // Only for shop stops
    portalAction?: 'enter' | 'exit';  // Only for portal stops
}

export interface ShoppingList {
    costs: Map<string, number>;   // itemName -> totalAmount
    gains: Map<string, number>;   // itemName -> totalAmount
}

// ============================================================================
// Navigation Types
// ============================================================================

export interface NavigationProgress {
    completedKeys: Set<string>;  // trade keys that are marked complete
    currentIndex: number;        // index of current stop in route
}

export type NavigationMode = 'follow' | 'manual';

/** Controls whether the navigation map view auto-switches with player world transitions */
export type ViewWorldMode = 'auto' | 'manual';

// ============================================================================
// Item Value Calculation Types
// ============================================================================

export interface PriceEntry {
    readonly price: number;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Shop owner; prices from one owner count as a single independent source */
    readonly owner?: string | undefined;
}

export interface ItemValueEntry {
    readonly name: string;
    readonly buyPrices: PriceEntry[];
    readonly sellPrices: PriceEntry[];
}

export type ItemValues = ReadonlyMap<string, ItemValueEntry>;

/**
 * Per-unit prices keyed by (result, cost) pair in base units, e.g. "hanging roots|diamond".
 * Lets a trade be compared with others paid in the same currency, and is the
 * market the currency graph reads exchange rates from.
 */
export type PairPrices = ReadonlyMap<string, readonly PriceEntry[]>;

/**
 * How a pair's cheapest price moved over a window (the last hour, 24 hours or 7
 * days), as the trend arrow in a trade row shows it (ADR-029): on the offers
 * at that price only, and only for real moves (at least
 * `PRICE_TRENDS.FLAT_PCT`). Built by src/history/trends-client.ts.
 */
export interface RowTrend {
    readonly direction: 'up' | 'down';
    /** The change, rounded to a whole percent, e.g. 12 */
    readonly percent: number;
    /** As shown: the arrow and the change, e.g. "▼12%" */
    readonly text: string;
    /** Tooltip and accessible name, e.g. "Cheapest price down 12 % in the last hour – show price history" */
    readonly label: string;
}

/** A window the price trends are read over: the last hour, 24 hours or 7 days */
export type PriceWindow = '1h' | '24h' | '7d';

/** The price change filter (ADR-023): pairs that moved this way over this window */
export interface PriceChange {
    readonly direction: RowTrend['direction'];
    readonly window: PriceWindow;
}

// ============================================================================
// Utility Types
// ============================================================================

export interface NormalizeResult {
    readonly matches: boolean;
    readonly amount: number;
}

export interface TrustedValueOptions {
    /** Independent shops required for core blocks (default 3) */
    minShops?: number;
    /** Independent shops required for all other items (default from config, else 2) */
    minItemShops?: number;
}

// ============================================================================
// Trade Input (for calculations)
// ============================================================================

export interface TradeInput {
    readonly resultName: string;
    readonly resultAmount: number;
    readonly costName: string;
    readonly costAmount: number;
    readonly item1Name: string;
    readonly item2?: Item | undefined;
    readonly x: number;
    readonly y: number;
    readonly z: number;
    /** Shop owner, if known */
    readonly owner?: string | undefined;
}

// ============================================================================
// Favorites Types
// ============================================================================

/**
 * A favorited item the user wants to watch for price drops.
 * Items are identified by normalized (lowercase) result item name.
 * Fields of earlier versions (`maxDeviation`, `targetPrice`) load and save unchanged, unused (ADR-035).
 */
export interface FavoriteItem {
    /** Normalized item name (lowercase) */
    readonly itemName: string;
    /** Timestamp when added (for sort order) */
    readonly addedAt: number;
    /** Whether a drop of its cheapest price raises an alert; on unless false (ADR-035) */
    readonly alert?: boolean | undefined;
}

/** One saved watchlist entry; unknown keys are kept, so settings of another version survive a save */
export const FavoriteItemSchema = v.looseObject({
    itemName: v.pipe(v.string(), v.minLength(1)),
    addedAt: v.pipe(v.number(), v.safeInteger(), v.gtValue(0)),
    alert: v.optional(v.boolean()),
});

/**
 * The cheaper currency an offer was compared with, when another currency is
 * the yardstick of its Deal % (ADR-037)
 */
export interface DealYardstick {
    /** Lowercase valuation name of the currency */
    readonly currency: string;
    /** What one unit usually costs in that currency, in emeralds at the exchange rate */
    readonly value: number;
    /** What one unit costs in this offer, in emeralds at the exchange rate */
    readonly offerValue: number;
    /** How much dearer the item usually is in the offer's own currency (at least `PRICE_GRAPH.MIN_SWITCH_GAP`) */
    readonly gap: number;
}

/**
 * Result of a deviation calculation.
 * Lives in types.ts to avoid a circular dependency between stores and search.
 */
export interface DeviationResult {
    /** The ratio of actual price to expected price (>1 = paying more) */
    readonly ratio: number;
    /** Percentage deviation, clamped to [-99, 999] for display */
    readonly percent: number;
    /** Display text like "+10%" or "−5%" */
    readonly text: string;
    /** True if good deal (negative deviation), false if bad, undefined if neutral */
    readonly isGood: boolean | undefined;
    /**
     * `market`: backed by enough independent shops of the offer's own market
     * (and of the yardstick's); `estimate`: a thin market leaning on the price
     * graph or on emerald values, shown as "≈" and never a deal (ADR-019, ADR-037)
     */
    readonly basis?: 'market' | 'estimate';
    /** The cheaper currency the offer was compared with, if not its own */
    readonly yardstick?: DealYardstick;
}

// ============================================================================
// Player Types
// ============================================================================

const PlayerPositionSchema = v.object({
    x: v.number(),
    y: v.number(),
    z: v.number()
});

const PlayerRotationSchema = v.object({
    pitch: v.number(),
    yaw: v.number(),
    roll: v.number()
});

const PlayerSchema = v.object({
    uuid: v.string(),
    name: v.string(),
    foreign: v.boolean(),
    position: PlayerPositionSchema,
    rotation: v.optional(PlayerRotationSchema),
    world: v.optional(v.string())
});

/** Schema for validating external player API response */
export const PlayersDataSchema = v.object({
    players: v.array(PlayerSchema)
});

/**
 * Player's look direction.
 * pitch: vertical (-90 to 90), yaw: horizontal heading, roll: usually 0
 */
export type Player = v.InferOutput<typeof PlayerSchema>;

// ============================================================================
// Default Configuration
// ============================================================================

/** Fallback configuration when config.json cannot be loaded or parsed */
export const DEFAULT_CONFIG: AppConfig = {
    dataUrl: 'https://web.peacefulvanilla.club/shops/data.json',
    dataRefreshMs: 60_000,
    squaremap: {
        baseUrl: 'https://web.peacefulvanilla.club/maps',
        playerRefreshMs: 1000
    },
    analysis: {
        shopClusterDistance: 16,
        maxTransitiveIterations: 10,
        minIndependentShops: 3
    }
};

