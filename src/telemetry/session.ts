/**
 * Starts the anonymous reports of a page view (ADR-028), once the app is idle:
 * unless the browser says no, loads the reporter when the view is sampled for
 * vitals or has an error to report. A lazy chunk, so the initial bundle only
 * has the error buffer.
 *
 * @module telemetry/session
 */

import { shouldCollect } from './consent.js';
import type { ErrorBuffer } from './error-buffer.js';

/** Sampling of the anonymous performance reports (ADR-028) */
const SESSION = {
    /** Share of page views that report Core Web Vitals (errors are reported on every consenting view) */
    VITALS_SAMPLE_RATE: 0.25,
    /** Wait after the first data load before the reporter loads, so it does not compete with rendering */
    IDLE_DELAY_MS: 2000,
} as const;

/** What the session needs from the app */
export interface SessionOptions {
    /** The `telemetryUrl` of the config */
    readonly url: string;
    /** Errors collected since the page started */
    readonly buffer: ErrorBuffer;
    /** Build id of the app */
    readonly build: string;
}

/**
 * Start the reporter if this page view may report.
 * @param options - The endpoint, the error buffer and the build id
 */
export function startSession(options: SessionOptions): void {
    const { buffer } = options;
    const consent = shouldCollect({
        doNotTrack: navigator.doNotTrack === '1',
        globalPrivacyControl: Reflect.get(navigator, 'globalPrivacyControl') === true,
        random: Math.random(),
        sampleRate: SESSION.VITALS_SAMPLE_RATE,
    });
    if (!consent.errors) {
        buffer.errors.length = 0;
        return;
    }
    const startReporter = (): void => {
        import('./rum.js').then(({ startRum }) => startRum({ ...options, vitals: consent.vitals })).catch(() => { /* reports are best effort */ });
    };
    // An error is worth reporting even on a view that is not sampled for vitals
    if (consent.vitals || buffer.errors.length > 0) {
        // Not while the app is busy with its first render
        setTimeout(startReporter, SESSION.IDLE_DELAY_MS);
    } else {
        buffer.onError = () => {
            buffer.onError = undefined;
            startReporter();
        };
    }
}
