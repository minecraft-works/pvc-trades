/**
 * Keys of what the page keeps in localStorage, and of what it deletes on load.
 *
 * @module constants/storage-keys
 */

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
    /** The route's mode (dynamic or static) and a static route's order (stores/route-plan-store.ts) */
    ROUTE_PLAN: 'shop-trades-route-plan',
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
    /** This device's sync token and id (src/sync, ADR-045); never sent anywhere but the sync Worker */
    SYNC_DEVICE: 'shop-trades-sync-device',
    /** What this device knows of the synced data, and its changes not yet sent (src/sync/sync-engine.ts) */
    SYNC_STATE: 'shop-trades-sync-state',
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
    // The galleries' sort menus: Art is always by colour, Collectables by name
    'shop-trades-map-art-sort',
    'shop-trades-collectables-sort',
] as const;
