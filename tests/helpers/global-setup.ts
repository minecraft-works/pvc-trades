/**
 * Playwright Global Setup
 * 
 * This file configures global settings that apply to all Playwright tests.
 * It's referenced in playwright.config.ts via the `use` configuration.
 */

import { test as base } from '@playwright/test';

import { mockDefaultEndpoints } from './default-endpoint-mocks.js';
import { disableAnimations } from './disable-animations.js';

/** Fixtures added to Playwright's */
interface SpecFixtures {
    /** Bodies of the telemetry beacons the page sent (mocked, see mockDefaultEndpoints) */
    telemetryBeacons: string[];
}

/**
 * Extended test with animation disabling and the default endpoint mocks.
 * Import this instead of `@playwright/test` in spec files to get animations disabled.
 */
export const test = base.extend<SpecFixtures>({
    // eslint-disable-next-line no-empty-pattern
    telemetryBeacons: async ({}, use) => {
        await use([]);
    },
    page: async ({ page, telemetryBeacons }, use) => {
        await mockDefaultEndpoints(page, telemetryBeacons);
        // Disable animations for faster, more stable tests
        await disableAnimations(page);
        await use(page);
    },
});

export { expect } from '@playwright/test';
