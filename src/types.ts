/**
 * Type definitions for the Shop Trade Viewer application
 */

import { z } from 'zod/mini';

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

const SquaremapConfigSchema = z.object({
    /** Map server base URL; tiles live at `{baseUrl}/tiles/...` */
    baseUrl: z.url(),
    playerRefreshMs: z.int().check(z.positive())
});

const AnalysisConfigSchema = z.object({
    shopClusterDistance: z.number().check(z.positive()),
    maxTransitiveIterations: z.int().check(z.positive()),
    minIndependentShops: z.int().check(z.positive()),
    /** Independent shops needed before a non-core item gets a market price (default 2) */
    minIndependentShopsPerItem: z.optional(z.int().check(z.positive()))
});

export const AppConfigSchema = z.object({
    dataUrl: z.string().check(z.minLength(1)),
    dataRefreshMs: z._default(z.int().check(z.positive()), 60_000),
    squaremap: SquaremapConfigSchema,
    analysis: AnalysisConfigSchema,
    /** Price history Worker; unset hides price history (localhost, tests, forks) */
    historyUrl: z.optional(z.url()),
    /** Real-user monitoring Worker; unset disables telemetry */
    telemetryUrl: z.optional(z.url())
});

export type AppConfig = z.infer<typeof AppConfigSchema>;

const BlockConversionSchema = z.object({
    base: z.string(),
    multiplier: z.number().check(z.positive()),
    /** False when the block cannot be crafted back into its base (quartz); such blocks stay a separate item */
    reversible: z.optional(z.boolean())
});

export const BlockConversionsSchema = z.record(z.string(), BlockConversionSchema);

export type BlockConversions = z.infer<typeof BlockConversionsSchema>;

// Trade Mapping Rules

export const MappingRuleSchema = z.object({
    item: z.string(),
    originalName: z.optional(z.string()),
    enchant: z.optional(z.record(z.string(), z.number())),
    customName: z.string(),
    lore: z.optional(z.string())
});

export type MappingRule = z.infer<typeof MappingRuleSchema>;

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
const ItemSchema = z.looseObject({
    type: z.string(),
    name: z._default(z.string(), ''),
    amount: z.number()
});

const RecipeSchema = z.looseObject({
    resultItem: ItemSchema,
    item1: ItemSchema,
    item2: z.optional(ItemSchema),
    stock: z.number()
});

const ShopSchema = z.looseObject({
    shopName: z.optional(z.string()),
    shopOwner: z.optional(z.string()),
    location: z.string(),
    world: z.string(),
    recipes: z.array(RecipeSchema)
});

/** Schema for validating external shop data JSON */
export const ShopDataSchema = z.object({
    data: z.array(ShopSchema)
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
    readonly shulkerItems: readonly ShulkerItem[] | undefined;
    readonly resultName: string;
    readonly resultAmount: number;
    /** Name the seller gave a filled shulker box, e.g. "mending" on a box of books */
    readonly resultLabel?: string | undefined;
    readonly costName: string;
    /** Name tag of the shopkeeper, if it has one */
    readonly shopName?: string | undefined;
    /** Player who owns the shop, if known */
    readonly shopOwner?: string | undefined;
}

export interface FilterResult {
    readonly trade: Trade;
    readonly matchResult: boolean;
    readonly matchCost: boolean;
    readonly displayName: string;
    readonly displayAmount: number;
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
    | 'world'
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

const CartItemSchema = z.object({
    trade: z.looseObject({
        x: z.number(),
        y: z.number(),
        z: z.number(),
        world: z.string(),
        item1: ItemSchema,
        resultItem: ItemSchema,
        stock: z.number(),
        resultName: z.string(),
        costName: z.string()
    }),
    quantity: z.int().check(z.nonnegative())
});

export const CartItemArraySchema = z.array(CartItemSchema);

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
 * How a pair's median moved over a window (the last hour, 24 hours or 7
 * days), as the trend arrow in a trade row shows it (ADR-029); only for real
 * moves (at least `PRICE_TRENDS.FLAT_PCT`). Built by src/history/trends-client.ts.
 */
export interface RowTrend {
    readonly direction: 'up' | 'down';
    /** The change, rounded to a whole percent, e.g. 12 */
    readonly percent: number;
    /** As shown: the arrow and the change, e.g. "▼12%" */
    readonly text: string;
    /** Tooltip and accessible name, e.g. "Price down 12 % in the last hour – show price history" */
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
 * A favorited item the user wants to watch for deals.
 * Items are identified by normalized (lowercase) result item name.
 */
export interface FavoriteItem {
    /** Normalized item name (lowercase) */
    readonly itemName: string;
    /** Optional: only highlight if deviation ≤ this value (e.g., -20 means 20% below market) */
    readonly maxDeviation?: number | undefined;
    /** Timestamp when added (for sort order) */
    readonly addedAt: number;
    /** Optional: alert when offered at or below this price per unit (ADR-030) */
    readonly targetPrice?: FavoriteTargetPrice | undefined;
    /** Whether matching offers raise a price alert (default off, so existing thresholds stay silent) */
    readonly alert?: boolean | undefined;
}

/** A watched item's target price: per 1 unit, in base units */
export interface FavoriteTargetPrice {
    readonly amount: number;
    /** Currency's valuation name, lowercase, e.g. 'diamond' */
    readonly currency: string;
}

/** A target price as saved; also validates one set in the watchlist */
export const FavoriteTargetPriceSchema = z.object({
    amount: z.number().check(z.positive(), z.lte(1e6)),
    currency: z.string().check(z.minLength(1)),
});

/** One saved watchlist entry; unknown keys are kept, so settings of a newer version survive a save by an older one */
export const FavoriteItemSchema = z.looseObject({
    itemName: z.string().check(z.minLength(1)),
    maxDeviation: z.optional(z.int().check(z.gte(-99), z.lte(999))),
    addedAt: z.int().check(z.positive()),
    targetPrice: z.optional(FavoriteTargetPriceSchema),
    alert: z.optional(z.boolean()),
});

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
    /** What the price was compared with: same-currency listings, or an estimate across currencies (ADR-019) */
    readonly basis?: 'same-currency' | 'cross-currency';
}

// ============================================================================
// Player Types
// ============================================================================

const PlayerPositionSchema = z.object({
    x: z.number(),
    y: z.number(),
    z: z.number()
});

const PlayerRotationSchema = z.object({
    pitch: z.number(),
    yaw: z.number(),
    roll: z.number()
});

const PlayerSchema = z.object({
    uuid: z.string(),
    name: z.string(),
    foreign: z.boolean(),
    position: PlayerPositionSchema,
    rotation: z.optional(PlayerRotationSchema),
    world: z.optional(z.string())
});

/** Schema for validating external player API response */
export const PlayersDataSchema = z.object({
    players: z.array(PlayerSchema)
});

/**
 * Player's look direction.
 * pitch: vertical (-90 to 90), yaw: horizontal heading, roll: usually 0
 */
export type Player = z.infer<typeof PlayerSchema>;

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

