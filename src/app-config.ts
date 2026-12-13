/**
 * The app's configuration (public/config.json): where the data comes from and
 * the valuation's `analysis` thresholds. The page reads it through the config
 * store; the scripts read the file with the same schema.
 *
 * @module app-config
 */

import * as v from 'valibot';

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
    telemetryUrl: v.optional(v.pipe(v.string(), v.trim(), v.url())),
    /** Device sync Worker (ADR-045); unset hides sync */
    syncUrl: v.optional(v.pipe(v.string(), v.trim(), v.url()))
});

export type AppConfig = v.InferOutput<typeof AppConfigSchema>;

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
