/**
 * The sync Worker's bindings (wrangler.toml).
 *
 * @module workers/sync/env
 */

import type { D1Database } from '../history/d1.js';
import type { KvStore } from '../shops/kv-store.js';
import type { DurableObjectNamespace, RateLimiter } from './runtime.js';

export interface Env {
    /** One object per account (`SyncAccount`) */
    SYNC_ACCOUNT: DurableObjectNamespace;
    /** The pairing directory (`PairingDirectory`), one object */
    PAIRING: DurableObjectNamespace;
    /** The shops reported from the game (`ShopReports`), one object */
    SHOP_REPORTS: DurableObjectNamespace;
    /** Limits account creation and code claims per IP address, and shop reports per account and IP address (`[[ratelimits]]` in wrangler.toml) */
    RATE_LIMITER: RateLimiter;
    /** Limits map art pictures per account and IP address: more than shops, as they come one at a time */
    MAP_ART_LIMITER: RateLimiter;
    /** Comma-separated origins of the app; requests without an Origin (the game mod) are allowed too */
    ALLOWED_ORIGINS: string;
    /** The shops Worker's admin shops namespace, where `ShopReports` publishes the reported shops; `POST /shops` answers 503 without it */
    ADMIN_SHOPS_KV?: KvStore;
    /** The history Worker's database, where map art pictures go; `POST /map-art` answers 503 without it */
    HISTORY_DB?: D1Database;
    /** Secret: comma-separated account ids whose shop reports publish; anyone else's wait as pending (ADR-048) */
    TRUSTED_SHOP_REPORTERS?: string;
}
