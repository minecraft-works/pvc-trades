/**
 * Playwright-BDD fixtures and step definition exports
 * 
 * This file sets up the connection between Playwright fixtures and BDD steps.
 * All step definition files should import Given, When, Then from here.
 */
import type { Page } from '@playwright/test';
import { createBdd,test as base } from 'playwright-bdd';

import { mockDefaultEndpoints } from '../../tests/helpers/default-endpoint-mocks';
import { disableAnimations } from '../../tests/helpers/disable-animations';
import { createMultiPlayerMock, createPlayerMock, type MultiPlayerMock,type PlayerMock } from '../../tests/helpers/player-mocks';

/**
 * Custom fixtures for BDD tests
 */
export interface BddFixtures {
    /** Player mock for navigation tests - created on demand */
    playerMock: PlayerMock;
    /** Multi-player mock for testing player markers on shop maps */
    multiPlayerMock: MultiPlayerMock;
    /** World ('overworld' | 'nether') of each tile requested, filled by trackTileWorlds() */
    tileRequests: string[];
    /** Bodies of the telemetry beacons the page sent (mocked, see mockDefaultEndpoints) */
    telemetryBeacons: string[];
}

const consoleErrorsByPage = new WeakMap<Page, string[]>();

/**
 * Console errors the page has logged since it was created.
 * @param page
 */
export function consoleErrors(page: Page): readonly string[] {
    return consoleErrorsByPage.get(page) ?? [];
}

/**
 * Extended test with custom fixtures
 */
export const test = base.extend<BddFixtures>({
    // Override page fixture to disable animations for faster, more stable tests
    page: async ({ page, telemetryBeacons }, use) => {
        const errors: string[] = [];
        consoleErrorsByPage.set(page, errors);
        page.on('console', message => {
            if (message.type() === 'error') { errors.push(message.text()); }
        });
        await mockDefaultEndpoints(page, telemetryBeacons);

        // Inject animation disable script before any page loads
        await disableAnimations(page);
        await use(page);
    },
    // Player mock is created fresh for each test
    // eslint-disable-next-line no-empty-pattern
    playerMock: async ({}, use) => {
        const mock = createPlayerMock('World');
        await use(mock);
    },
    // Multi-player mock is created fresh for each test
    // eslint-disable-next-line no-empty-pattern
    multiPlayerMock: async ({}, use) => {
        const mock = createMultiPlayerMock();
        await use(mock);
    },
    // Tile requests tracking
    // eslint-disable-next-line no-empty-pattern
    tileRequests: async ({}, use) => {
        const requests: string[] = [];
        await use(requests);
    },
    // eslint-disable-next-line no-empty-pattern
    telemetryBeacons: async ({}, use) => {
        await use([]);
    },
    // A scenario tagged @touch runs on a touch screen: Chromium only emulates the coarse pointer with isMobile and touch
    isMobile: async ({ $tags, isMobile }, use) => {
        await use(isMobile || $tags.includes('@touch'));
    },
    hasTouch: async ({ $tags, hasTouch }, use) => {
        await use(hasTouch || $tags.includes('@touch'));
    },
});

/**
 * BDD step definition functions
 * Import these in your step definition files
 */
export const { Given, When, Then } = createBdd(test);
