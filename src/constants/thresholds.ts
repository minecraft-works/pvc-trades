/**
 * Thresholds, limits and timings of the page: the Deal %, the search, the
 * menus, the price trends, alerts, telemetry and the shop data worker. A
 * constant only lazy code uses goes in its lazy module instead (ADR-021).
 *
 * @module constants/thresholds
 */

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

/** The new trades (ADR-034): the 🆕 rows and the "New (24 h)" filter */
export const NEW_TRADES = {
    /** A trade that appeared during the visit stops being new after this long, like on the server */
    MAX_AGE_MS: 24 * 60 * 60 * 1000,
} as const;

/** Background refresh of the shop data (the interval itself is `dataRefreshMs` in config.json) */
export const DATA_REFRESH = {
    /** A refresh that hasn't finished downloading after this long is aborted and retried next time */
    FETCH_TIMEOUT_MS: 30_000,
} as const;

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
    /** While typing, the field's list (suggestions and category counts) follows once the keys rest this long; the results follow every key */
    MENU_REST_MS: 150,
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
    /** Matching trades listed for a selected shop */
    MAX_SHOP_TRADES: 5,
    /** Most zoom when fitting the shops into view */
    MAX_FIT_ZOOM: 1,
    /** Widest zoom used by automatic fit (manual zoom can still go out to the world's full minZoom) */
    AUTO_FIT_MIN_ZOOM: -5,
} as const;

/** The views over the search (ADR-058) */
export const VIEW_TIMING = {
    /** How long the search rests before the Map view draws its results again: the tiles aren't fetched at every key */
    MAP_REFRESH_MS: 500,
    /** Latest the tab counts and the view shown follow a search, when the page is never idle */
    IDLE_TIMEOUT_MS: 300,
    /** Where the browser has no idle callback: how long after a search they follow */
    IDLE_FALLBACK_MS: 100,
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

/** The + (add to cart) button of a trade row */
export const CART_BUTTON = {
    /** How long the button shows the "added" flash */
    ADDED_FLASH_MS: 200,
} as const;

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

/** Limits of the error buffer, which is in the initial bundle (the report's are in telemetry/batch.ts, which is not) */
export const RUM_BUFFER = {
    /** Distinct errors kept per page view */
    MAX_ERRORS: 10,
    /** Longest raw error text kept in memory before it is scrubbed */
    MAX_RAW_CHARS: 600,
} as const;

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

/** Shop data worker (src/data-loader/shop-data.worker.ts) */
export const SHOP_WORKER = {
    /** Trades per message to the page: each message is read in a task of its own, so none blocks for long */
    TRADES_PER_MESSAGE: 1000,
    /** A worker that hasn't answered a request after this long counts as failed: that and later requests run on the main thread */
    PROCESS_TIMEOUT_MS: 15_000,
} as const;
