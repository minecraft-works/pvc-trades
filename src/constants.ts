/**
 * Application-wide constants
 * 
 * Centralizes magic numbers, CSS classes, selectors, and configuration values
 * to make them easier to find, update, and document.
 * 
 * @module constants
 */

import type { SortDirection } from './types.js';

// =====================================================================
// ============================================================================
// Navigation Constants
// =====================================================================
// ============================================================================

/** Navigation-related thresholds and timing */
export const NAVIGATION = {
    /** Distance in blocks to auto-complete a shop stop */
    ARRIVAL_THRESHOLD: 8,
    /** Distance in blocks to show nearby shop tooltip */
    NEARBY_THRESHOLD: 100,
    /** Distance in blocks to trigger route recalculation */
    RECALCULATION_THRESHOLD: 10,
} as const;

/** Height-based zoom configuration for navigation map */
export const ZOOM_HEIGHT = {
    /** Player Y coordinate at which zoom is at maximum (ground level) */
    MIN_HEIGHT: 63,
    /** Player Y coordinate at which zoom is at minimum (high altitude) */
    MAX_HEIGHT: 300,
    /** Zoom level at MIN_HEIGHT (closest / most detail) */
    MAX_ZOOM: 2,
    /** Zoom level at MAX_HEIGHT (furthest / most overview) */
    MIN_ZOOM: -3,
} as const;

// =====================================================================
// ============================================================================
// Deviation Constants
// =====================================================================
// ============================================================================

/** Price deviation display limits */
export const DEVIATION = {
    MIN_PERCENT: -99,
    MAX_PERCENT: 999,
} as const;

/** The price graph and the cross-currency yardstick of the Deal % (ADR-037) */
export const PRICE_GRAPH = {
    /**
     * Independent shops at which a market's own median and the price graph count
     * equally: σ² (a shop around its market) / τ² (a market around the graph),
     * estimated from the data with scripts/price-graph-main.ts
     */
    SHRINKAGE_SHOPS: 0.2,
    /** A currency takes part in cross-currency comparison only when its emerald buy rate is at most this much above its sell rate */
    MAX_RATE_SPREAD: 1.5,
    /** Another currency is the yardstick only when the item's market there is at least this much cheaper (exchange margin and the walk) */
    MIN_SWITCH_GAP: 1.5,
    /** From this gap the deal tooltip says "much cheaper" */
    MUCH_CHEAPER_GAP: 3,
    /** Most Gauss-Seidel sweeps of the price graph fit */
    MAX_SWEEPS: 1000,
    /** The fit stops when no log value moves more than this in a sweep */
    TOLERANCE: 1e-7,
} as const;

// =====================================================================
// ============================================================================
// Sort Constants
// =====================================================================
// ============================================================================

/** Sort direction values */
export const SORT = {
    ASC: 'asc' as SortDirection,
    DESC: 'desc' as SortDirection,
} as const;

// =====================================================================
// ============================================================================
// Storage Keys
// =====================================================================
// ============================================================================

/** localStorage keys for persistence */
export const STORAGE_KEYS = {
    CART: 'shop-trades-cart',
    FAVORITES: 'shop-trades-favorites',
    NAV_PROGRESS: 'shop-trades-nav-progress',
    NAV_PLAYER: 'shop-trades-nav-player',
    NAV_TAB: 'shop-trades-nav-tab',
    NAV_MODE: 'shop-trades-nav-mode',
    NAV_VIEW_WORLD: 'shop-trades-nav-view-world',
    NAV_VIEW_WORLD_MODE: 'shop-trades-nav-view-world-mode',
    /** Reference prices of the watchlist drop alerts, so a drop alerts once */
    ALERT_PRICES: 'shop-trades-alert-prices',
    /** Whether price alerts may show system notifications */
    ALERT_NOTIFY: 'shop-trades-alert-notify',
    /** Whether the flip alert is on: a change in the best flips alerts (src/favorites/flip-alerts.ts) */
    FLIP_ALERTS: 'shop-trades-flip-alerts',
    /** Recent searches offered at the top of the search field menus */
    RECENT_SEARCHES: 'shop-trades-recent-searches',
    /** Shops and owners hidden from the results (stores/hidden-shops-store.ts) */
    HIDDEN_SHOPS: 'shop-trades-hidden-shops',
    /** Where the player named in NAV_PLAYER was last seen, for the Nearby filter while they are offline (ADR-043) */
    MY_LAST_POSITION: 'shop-trades-my-last-position',
} as const;

/**
 * localStorage keys of removed features, deleted on load (stores/obsolete-storage.ts).
 * The daily deals dashboard kept its trade snapshots here (ADR-034); the
 * target price alerts their announced offers (ADR-035).
 */
export const OBSOLETE_STORAGE_KEYS = [
    'shop-trades-snapshot',
    'shop-trades-snapshot-dev2',
    'shop-trades-snapshot-dev3',
    'shop-trades-snapshot-dev4',
    'shop-trades-alerts-seen',
    'shop-trades-telemetry',
] as const;

// =====================================================================
// ============================================================================
// New Trades
// =====================================================================
// ============================================================================

/** The new trades (ADR-034): the 🆕 rows and the "New (24 h)" filter */
export const NEW_TRADES = {
    /** A trade that appeared during the visit stops being new after this long, like on the server */
    MAX_AGE_MS: 24 * 60 * 60 * 1000,
} as const;

// =====================================================================
// ============================================================================
// Shop Data Refresh
// =====================================================================
// ============================================================================

/** Background refresh of the shop data (the interval itself is `dataRefreshMs` in config.json) */
export const DATA_REFRESH = {
    /** A refresh that hasn't finished downloading after this long is aborted and retried next time */
    FETCH_TIMEOUT_MS: 30_000,
} as const;

// =====================================================================
// ============================================================================
// Quick Search
// =====================================================================
// ============================================================================

/** Fast-probing helpers: quick bar, autocomplete and URL history */
export const QUICK_SEARCH = {
    /** "Deals only" keeps trades at or below this deviation */
    DEALS_ONLY_MAX_PERCENT: -75,
    /** Maximum autocomplete suggestions */
    MAX_SUGGESTIONS: 8,
    /** Item names above the field's menu (categories, shops, filters) while typing */
    MAX_SUGGESTIONS_WITH_MENU: 5,
    /** Minimum typed characters before suggestions appear */
    MIN_SUGGESTION_CHARS: 2,
    /** A search that stays unchanged this long becomes a browser history entry */
    HISTORY_SETTLE_MS: 800,
    /** Space kept between an open field menu and a phone's on-screen keyboard */
    MENU_KEYBOARD_GAP_PX: 8,
    /** An open field menu never gets shorter than this, even with little room left */
    MENU_MIN_HEIGHT_PX: 160,
    /** The biome item rules load when the browser is idle after the first data load, at the latest after this */
    BIOME_PREFETCH_TIMEOUT_MS: 5000,
} as const;

/** Recent searches at the top of the search field menus (search/recent-searches.ts) */
export const RECENT_SEARCHES = {
    /** Searches kept and offered */
    MAX_ENTRIES: 5,
    /** A search with results left unchanged this long counts as made, without a pick or a click */
    SETTLE_MS: 4000,
    /** A search that only adds letters to the newest entry this soon after it replaces it ("ely" → "elytra") */
    REFINE_WINDOW_MS: 30_000,
} as const;

/** The Nearby filter and the distance origin (ADR-043) */
export const NEARBY = {
    /** Radii the Nearby menu offers, in overworld blocks */
    RADII: [250, 500, 1000, 2000, 5000],
    /** Radius of a Nearby filter picked without one */
    DEFAULT_RADIUS: 1000,
    /** Largest radius a link may ask for */
    MAX_RADIUS: 100_000,
    /** Live positions re-run the search at most this often */
    UPDATE_MS: 5000,
    /** A live position closer than this to the last one used doesn't re-run the search */
    MIN_MOVE_BLOCKS: 16,
} as const;

/** The results map (ADR-043) */
export const RESULTS_MAP = {
    /** Most shops it marks: the first ones in the results' order */
    MAX_SHOPS: 300,
    /** Matching trades listed for a selected shop */
    MAX_SHOP_TRADES: 5,
    /** Most zoom when fitting the shops into view */
    MAX_FIT_ZOOM: 1,
} as const;

/** Trade row context menu */
export const CONTEXT_MENU = {
    /** How long "Copied" stays visible before the menu closes */
    COPY_FEEDBACK_MS: 700,
    /** Touch must stay down this long to open the menu */
    LONG_PRESS_MS: 500,
    /** A finger moving further than this is scrolling, not pressing */
    LONG_PRESS_TOLERANCE_PX: 10,
    /** Items listed for a mixed shulker box: its most plentiful contents only, so the menu stays short */
    MAX_SHULKER_ITEMS: 4,
} as const;

/** Toast notifications (src/rendering/toast.ts) */
export const TOAST = {
    /** How long a toast stays visible unless the call sets its own timeout */
    DEFAULT_TIMEOUT_MS: 6000,
    /** Toasts shown at once; a new one beyond this closes the oldest */
    MAX_VISIBLE: 3,
} as const;

/** The + (add to cart) button of a trade row */
export const CART_BUTTON = {
    /** How long the button shows the "added" flash */
    ADDED_FLASH_MS: 200,
} as const;

// =====================================================================
// ============================================================================
// CSS Classes
// =====================================================================
// ============================================================================

/** CSS class names used in JavaScript */
export const CSS_CLASSES = {
    CART_EMPTY: 'cart-empty',
    TRADE_ROW: 'trade-row',
} as const;

// =====================================================================
// ============================================================================
// DOM Selectors
// =====================================================================
// ============================================================================

/** CSS selectors for querying DOM elements */
export const SELECTORS = {
    MAP_DIALOG: '#map-dialog',
    NAV_DIALOG: '#nav-dialog',
    PLAYER_NAME_INPUT: '#player-name-input',
    CLOSE_MATRIX: '#close-matrix',
    RECENTER_MAP: '#recenter-map',
    NAV_VIEW_MODE_TOGGLE: '#nav-view-mode-toggle',
    NAV_WORLD_TOGGLE: '#nav-world-toggle',
} as const;

// =====================================================================
// ============================================================================
// Dialog IDs
// =====================================================================
// ============================================================================

/** Dialog element IDs (without #) */
export const DIALOG_IDS = {
    CART: 'cart-dialog',
    HELP: 'help-dialog',
    MAP: 'map-dialog',
    MATRIX: 'matrix-dialog',
    NAV: 'nav-dialog',
} as const;

// =====================================================================
// ============================================================================
// World Identifiers
// =====================================================================
// ============================================================================

/** Minecraft world/dimension identifiers */
export const WORLDS = {
    OVERWORLD: 'overworld',
    NETHER: 'the_nether',
    END: 'the_end',
    /** Nether coordinate ratio (nether * 8 = overworld) */
    NETHER_RATIO: 8,
} as const;

/** Longest message Minecraft's chat accepts, in characters */
export const MINECRAFT_CHAT_MAX_LENGTH = 256;

// =====================================================================
// ============================================================================
// Admin Shops
// =====================================================================
// ============================================================================

/**
 * Shop owner of the admin shops (the server's spawn villagers). The shops
 * Worker renames the mapper's `##ADMIN##` to this; workers/shops/admin-shops.ts
 * has its own copy (it can't import from src), so the two must match. The space
 * means no player can have this name.
 */
export const ADMIN_SHOP_OWNER = 'Server Admins';

// =====================================================================
// ============================================================================
// Column Identifiers
// =====================================================================
// ============================================================================

/** Sort column identifiers */
export const COLUMNS = {
    COST_NAME: 'cost-name',
    RESULT_NAME: 'result-name',
    COST_AMT: 'cost-amt',
    RESULT_AMT: 'result-amt',
} as const;

// =====================================================================
// ============================================================================
// Price History (ADR-029)
// =====================================================================
// ============================================================================

// The constants of the price history view are in src/history/history-constants.ts:
// they are only needed once the trade details load it, so they stay out of the
// initial bundle (ADR-021).

/** The hourly snapshot job (scripts/history-snapshot.ts) */
export const HISTORY_SNAPSHOT = {
    /** A median that moved less than this fraction is not written again */
    MEDIAN_EPSILON: 0.005,
    /** More changed rows than this in one run fails the job instead of eating the D1 write quota */
    MAX_ROWS_PER_RUN: 20_000,
    /** Rows sent per D1 statement (as one JSON parameter) */
    ROWS_PER_STATEMENT: 500,
    /** Longer item or currency names are not recorded; the history Worker rejects them too */
    MAX_NAME_LENGTH: 128,
    /** A trade back after being gone this long (seconds) is new again; a shorter gap keeps its first sighting (ADR-034) */
    TRADE_RETURN_S: 86_400,
    /** Fewer in-stock trades than this share of the recorded ones looks like a broken feed: no trade is recorded */
    MIN_PRESENT_SHARE: 0.5,
    /** ...unless the feed was that small for this many snapshots in a row (this one included): the market shrank */
    SHRINK_ACCEPT_RUNS: 3,
    /** More new trades than this share of the in-stock ones is a re-keying or the first run: recorded as baseline, not new */
    MAX_NEW_SHARE: 0.5,
} as const;

/**
 * Version of the base-unit and valuation model behind the recorded prices. Bump
 * it when that model changes: the history
 * restarts, as older medians are not comparable. Bump it too when `getTradeKey()`
 * changes: the next snapshot records every trade under its new key as baseline,
 * not as new (ADR-034). workers/history/index.ts has a copy that must match.
 */
export const HISTORY_MODEL_VERSION = 1;

/** The price trends: the arrows in the trade rows (app/history-updates.ts) and the trade details (ADR-029) */
export const PRICE_TRENDS = {
    /** The trade details also show the change over this many days (and over 24 hours) */
    DAYS: 7,
    /** A change smaller than this (percent, either way) reads as steady: no arrow in the rows; the history Worker has a copy */
    FLAT_PCT: 3,
    /** Two prices within this share of each other are the same price: the offers at a pair's cheapest price carry its trend */
    SAME_PRICE_TOLERANCE: 1e-9,
    /** Length of each window of the price change filter, in seconds: it has data once the history is that old (ADR-023) */
    WINDOW_SECONDS: { '1h': 3600, '24h': 86_400, '7d': 604_800 },
} as const;

// =====================================================================
// ============================================================================
// Real-user Monitoring (ADR-028)
// =====================================================================
// ============================================================================

/** Sampling and size limits of the anonymous performance and error reports */
export const RUM = {
    /** Share of page views that report Core Web Vitals (errors are reported on every consenting view) */
    VITALS_SAMPLE_RATE: 0.25,
    /** Events in one report; the Worker enforces the same limit (workers/telemetry/index.ts) */
    MAX_EVENTS: 20,
    /** Longest error message sent; the Worker enforces the same limit */
    MAX_MESSAGE_CHARS: 160,
    /** Wait after the first data load before the reporter loads, so it does not compete with rendering */
    IDLE_DELAY_MS: 2000,
} as const;

/** Limits of the error buffer, which is in the initial bundle (so apart from `RUM`, which is not) */
export const RUM_BUFFER = {
    /** Distinct errors kept per page view */
    MAX_ERRORS: 10,
    /** Longest raw error text kept in memory before it is scrubbed */
    MAX_RAW_CHARS: 600,
} as const;

// =====================================================================
// ============================================================================
// Progressive Web App (ADR-026)
// =====================================================================
// ============================================================================

// The app's side of the service worker: single constants, not an object, so
// the minifier inlines them.

/** Response header with the time (epoch ms) the service worker stored the shop data; only its stored copy has it */
export const PWA_STORED_AT_HEADER = 'X-PVC-Stored-At';

/** Shop data older than this shows its date as well as its time */
export const PWA_SHOW_DATE_AFTER_MS = 86_400_000;

/** Check for a new version when the page becomes visible and the last check is older than this (src/pwa/register.ts) */
export const PWA_UPDATE_CHECK_MS = 3_600_000;
/** Only the service worker uses these (src/pwa/service-worker.ts), so they stay out of the app's bundle */
export const SERVICE_WORKER = {
    /** A shop data refresh that gets no answer within this falls back to the stored copy */
    DATA_NETWORK_TIMEOUT_MS: 8000,
    /** App shell cache name, followed by the build's content hash */
    SHELL_CACHE_PREFIX: 'pvc-shell-',
    /** Cache with the last shop data; one entry that outlives app versions */
    DATA_CACHE: 'pvc-data-v1',
    /** Cache key of that entry, relative to the scope (never a real file) */
    DATA_CACHE_KEY: 'shop-data',
} as const;

// ============================================================================
// Watchlist Price Drop Alerts (ADR-030, ADR-035)
// =====================================================================
// ============================================================================

/** Watchlist price drop alerts (src/favorites/price-alerts.ts) */
export const ALERTS = {
    /** Smallest drop of the cheapest offer that alerts, in percent of the reference price */
    MIN_DROP_PCT: 5,
    /** A dearer cheapest offer becomes the reference after this long without the lower price (24 h) */
    REBASE_MS: 86_400_000,
    /** Shop data refresh while the tab is hidden, only with system notifications on (5 min) */
    HIDDEN_REFRESH_MS: 300_000,
    /** Longest alert text; names come from a public feed */
    MAX_TEXT_CHARS: 120,
    /** The flip alert watches this many best flips (src/favorites/flip-alerts.ts) */
    FLIP_TOP_COUNT: 3,
} as const;

// ============================================================================
// Shop Data Worker (ADR-032)
// ============================================================================

/** Shop data worker (src/data-loader/shop-data.worker.ts) */
export const SHOP_WORKER = {
    /** Trades per message to the page: each message is read in a task of its own, so none blocks for long */
    TRADES_PER_MESSAGE: 1000,
    /** A worker that hasn't answered a request after this long counts as failed: that and later requests run on the main thread */
    PROCESS_TIMEOUT_MS: 15_000,
} as const;
