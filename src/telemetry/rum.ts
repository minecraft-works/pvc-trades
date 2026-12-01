/**
 * The reporter: measures Core Web Vitals and sends one anonymous report per
 * page view when the page is hidden (ADR-028). Loaded on demand, so the
 * `web-vitals` library costs nothing on views that are not sampled.
 *
 * @module telemetry/rum
 */

import { type BatchContext, buildBatch, collectUrl, type VitalName, type VitalRating } from './batch.js';
import { isOptedOut } from './consent.js';
import type { ErrorBuffer } from './error-buffer.js';
import { createVitalsQueue } from './vitals-queue.js';

/** What the reporter needs from the app */
export interface RumOptions {
    /** The `telemetryUrl` of the config */
    readonly url: string;
    /** Errors collected so far, and from now on */
    readonly buffer: ErrorBuffer;
    /** Whether this page view is sampled for Core Web Vitals */
    readonly vitals: boolean;
    /** Build id of the app */
    readonly build: string;
}

const RATINGS: Readonly<Record<string, VitalRating>> = { good: 'g', 'needs-improvement': 'ni', poor: 'p' };

function effectiveConnectionType(): string | undefined {
    const connection: unknown = Reflect.get(navigator, 'connection');
    const type: unknown = typeof connection === 'object' && connection !== null ? Reflect.get(connection, 'effectiveType') : undefined;
    return typeof type === 'string' ? type : undefined;
}

/**
 * `sendBeacon` survives the page closing; a keep-alive request is the fallback
 * @param url - The `telemetryUrl` of the config
 * @param body - The report
 */
function send(url: string, body: string): void {
    const target = collectUrl(url);
    if (!('sendBeacon' in navigator && navigator.sendBeacon(target, new Blob([body], { type: 'text/plain' })))) {
        fetch(target, { method: 'POST', keepalive: true, mode: 'no-cors', body }).catch(() => { /* reports are best effort */ });
    }
}

/**
 * Start measuring and reporting. Reports once when the page is hidden (or
 * `pagehide` fires), if there is anything to report.
 * @param options - The endpoint, the error buffer and the sampling decision
 */
export async function startRum(options: RumOptions): Promise<void> {
    const queue = createVitalsQueue();
    let navigation: string | undefined;

    if (options.vitals) {
        const { onCLS, onFCP, onINP, onLCP, onTTFB } = await import('web-vitals');
        const record = (metric: { name: VitalName; value: number; rating: string; navigationType: string }): void => {
            queue.record({ n: metric.name, v: metric.value, r: RATINGS[metric.rating] ?? 'p' }, metric.navigationType);
            navigation = metric.navigationType;
        };
        for (const observe of [onLCP, onINP, onCLS, onFCP, onTTFB]) {
            observe(record);
        }
    }

    const flush = (): void => {
        const context: BatchContext = {
            navigation,
            build: options.build,
            device: matchMedia('(pointer: coarse)').matches ? 'm' : 'd',
            connection: effectiveConnectionType(),
            origin: location.origin,
        };
        const vitals = queue.take();
        // Reports turned off in the privacy dialog stop at once, not at the next page view
        const body = isOptedOut() ? undefined : buildBatch(context, { vitals, errors: options.buffer.errors });
        options.buffer.errors.length = 0;
        if (body !== undefined) { send(options.url, body); }
    };
    // Registered after web-vitals' own listeners, so its final values are in before the flush
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') { flush(); }
    });
    globalThis.addEventListener('pagehide', flush);
    if (document.visibilityState === 'hidden') { flush(); }
}
