/**
 * Anonymous performance and error reports (ADR-028). Only a tiny error buffer
 * is in the initial bundle; everything else (the privacy link, the consent
 * check, the reporter) loads on demand.
 *
 * @module app/telemetry-setup
 */

import { getConfig } from '../stores/index.js';
import { buildIdFromUrl } from '../telemetry/build-id.js';
import { installErrorBuffer } from '../telemetry/error-buffer.js';

/** The reporting set up by {@link setupTelemetry} */
export interface Telemetry {
    /** Once the config is loaded: start reporting, if the config has a telemetry Worker */
    readonly start: () => void;
}

/**
 * Start collecting errors in memory. Nothing is sent and no code loads until
 * {@link Telemetry.start}, and not at all without a `telemetryUrl` in the config.
 * @returns The handle to start reporting with
 */
export function setupTelemetry(): Telemetry {
    const buffer = installErrorBuffer();
    return {
        start: () => {
            const url = getConfig().telemetryUrl;
            if (url !== undefined) {
                import('../telemetry/session.js').then(({ startSession }) => { startSession({ url, buffer, build: buildIdFromUrl(import.meta.url) }); }).catch(() => { /* reports are best effort */ });
            }
        },
    };
}
