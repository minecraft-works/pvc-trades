/**
 * Default mocks for the Worker endpoints of optional features, installed for every
 * Playwright spec and BDD scenario so no test reaches a real endpoint. A test that
 * needs other answers registers its own route afterwards (the last route wins).
 * @module tests/helpers/default-endpoint-mocks
 */

import type { Page } from '@playwright/test';

import { HISTORY_MAP_ART_ROUTE_PATTERN, HISTORY_NEW_TRADES_ROUTE_PATTERN, HISTORY_ROUTE_PATTERN, HISTORY_TRENDS_ROUTE_PATTERN, PLAYERS_STREAM_ROUTE_PATTERN, TELEMETRY_ROUTE_PATTERN } from './endpoints.js';

/** The Workers are on other origins: without this the browser hides the mocked answers */
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };

/**
 * Answer the player stream with 404 (the app falls back to polling at once), price
 * history with no points, no trends, no new trades and no map art (an empty history: the app keeps
 * its own comparison), and telemetry with 204, recording each beacon's body.
 * @param page - Page
 * @param telemetryBeacons - Receives the body of every telemetry request, in order
 */
export async function mockDefaultEndpoints(page: Page, telemetryBeacons: string[]): Promise<void> {
    await page.route(PLAYERS_STREAM_ROUTE_PATTERN, route => route.fulfill({ status: 404, headers: CORS_HEADERS }));
    await page.route(HISTORY_ROUTE_PATTERN, route => route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({ points: [] }),
    }));
    await page.route(HISTORY_TRENDS_ROUTE_PATTERN, route => route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({ to: 0, trends: {} }),
    }));
    await page.route(HISTORY_NEW_TRADES_ROUTE_PATTERN, route => route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({ since: 0, to: 0, keys: [] }),
    }));
    await page.route(HISTORY_MAP_ART_ROUTE_PATTERN, route => route.fulfill({
        status: 200,
        headers: CORS_HEADERS,
        contentType: 'application/json',
        body: JSON.stringify({ v: 1, shops: [] }),
    }));
    await page.route(TELEMETRY_ROUTE_PATTERN, route => {
        telemetryBeacons.push(route.request().postData() ?? '');
        return route.fulfill({ status: 204, headers: CORS_HEADERS });
    });
}
