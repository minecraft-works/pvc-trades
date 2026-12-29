/**
 * The app's configuration (public/config.json): where the data comes from and
 * the valuation's `analysis` thresholds. The page reads it through the config
 * store; the scripts read the file with the same guard.
 *
 * @module app-config
 */

import * as g from './guards.js';

const WorldMaxSpanGuard = g.object({
    overworld: g.optional(g.positiveInteger),
    the_nether: g.optional(g.positiveInteger),
    the_end: g.optional(g.positiveInteger),
});

const SquaremapConfigGuard = g.object({
    /** Map server base URL; tiles live at `{baseUrl}/tiles/...` */
    baseUrl: g.url,
    playerRefreshMs: g.positiveInteger,
    /** Maximum zoom-out span in blocks per world (optional: defaults to built-in per-world spans) */
    worldMaxSpan: g.optional(WorldMaxSpanGuard),
});

const AnalysisConfigGuard = g.object({
    shopClusterDistance: g.positiveNumber,
    maxTransitiveIterations: g.positiveInteger,
    minIndependentShops: g.positiveInteger,
    /** Independent shops needed before a non-core item gets a market price (default 2) */
    minIndependentShopsPerItem: g.optional(g.positiveInteger)
});

export const AppConfigGuard = g.object({
    dataUrl: g.nonEmptyString,
    dataRefreshMs: g.optional(g.positiveInteger, 60_000),
    squaremap: SquaremapConfigGuard,
    analysis: AnalysisConfigGuard,
    /** Price history Worker; unset hides price history (localhost, tests, forks) */
    historyUrl: g.optional(g.url),
    /** Real-user monitoring Worker; unset disables telemetry */
    telemetryUrl: g.optional(g.url),
    /** Device sync Worker (ADR-045); unset hides sync */
    syncUrl: g.optional(g.url)
});

export type AppConfig = g.GuardOutput<typeof AppConfigGuard>;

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
