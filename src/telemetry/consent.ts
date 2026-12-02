/**
 * Whether this page view may send anonymous reports (ADR-028).
 *
 * @module telemetry/consent
 */

/** What decides whether a page view reports */
export interface ConsentSignals {
    /** The browser's Do Not Track setting is on */
    readonly doNotTrack: boolean;
    /** The browser's Global Privacy Control setting is on */
    readonly globalPrivacyControl: boolean;
    /** A random number in [0, 1), drawn once per page view */
    readonly random: number;
    /** Share of page views that report vitals */
    readonly sampleRate: number;
}

/** What this page view reports */
export interface Consent {
    /** Report Core Web Vitals (sampled) */
    readonly vitals: boolean;
    /** Report JavaScript errors */
    readonly errors: boolean;
}

/**
 * Decide what a page view reports. Any privacy signal turns everything off;
 * errors are reported on every other view, vitals only on a sample.
 * @param signals - The visitor's settings and this view's random draw
 * @returns What to report
 *
 * @example
 * shouldCollect({ doNotTrack: false, globalPrivacyControl: true, random: 0, sampleRate: 1 })
 * // { vitals: false, errors: false }
 */
export function shouldCollect(signals: ConsentSignals): Consent {
    const allowed = !signals.doNotTrack && !signals.globalPrivacyControl;
    return { errors: allowed, vitals: allowed && signals.random < signals.sampleRate };
}
