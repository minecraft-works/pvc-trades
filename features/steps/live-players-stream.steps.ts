/**
 * Step definitions for live player positions over Server-Sent Events (ADR-027).
 * The stream is mocked with mockPlayerStream(); the JSON endpoint is mocked to
 * count polls, which must not happen while the stream works.
 */
import type { Page, Request } from '@playwright/test';
import { expect } from '@playwright/test';

import { PLAYERS_ROUTE_PATTERN, PLAYERS_STREAM_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { mockPlayerStream, type PlayerState, type PlayerStreamMock } from '../../tests/helpers/player-mocks';
import { Given, Then, When } from './fixtures';

/** The mocked stream of a scenario and the polls the page made */
interface StreamScenario {
    readonly stream: PlayerStreamMock;
    readonly polls: () => number;
    /** Resolves when the page aborts a stream connection */
    closed?: Promise<Request>;
}

const scenarios = new WeakMap<Page, StreamScenario>();

/**
 * The scenario's stream, mocked on first use
 * @param page - Page
 * @returns Stream mock and poll counter
 */
async function streamScenario(page: Page): Promise<StreamScenario> {
    const existing = scenarios.get(page);
    if (existing) { return existing; }
    let polls = 0;
    await page.route(PLAYERS_ROUTE_PATTERN, route => {
        polls++;
        return route.fulfill({
            status: 200,
            headers: { 'Access-Control-Allow-Origin': '*' },
            contentType: 'application/json',
            body: JSON.stringify({ players: [] }),
        });
    });
    const scenario: StreamScenario = { stream: await mockPlayerStream(page), polls: () => polls };
    scenarios.set(page, scenario);
    return scenario;
}

function overworldPlayer(name: string, x: number, z: number): PlayerState {
    return {
        uuid: `stream-${name}`,
        name,
        foreign: false,
        position: { x, y: 64, z },
        rotation: { pitch: 0, yaw: 0, roll: 0 },
        world: 'World',
    };
}

async function setVisibility(page: Page, state: DocumentVisibilityState): Promise<void> {
    await page.evaluate((visibility) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
        document.dispatchEvent(new Event('visibilitychange'));
    }, state);
}

Given(String.raw`the live stream sends {string} in the overworld at \({int}, {int}\)`, async ({ page }, name: string, x: number, z: number) => {
    const { stream } = await streamScenario(page);
    stream.send([overworldPlayer(name, x, z)]);
});

Given('the live stream sends only other players', async ({ page }) => {
    const { stream } = await streamScenario(page);
    stream.send([overworldPlayer('SomeoneElse', 0, 0)]);
});

Given('the live stream is unavailable', async ({ page }) => {
    await page.route(PLAYERS_STREAM_ROUTE_PATTERN, route => route.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' } }));
});

When('I open the map of an overworld shop', async ({ page }) => {
    await page.locator('#view-tab-map:enabled').click();
    await expect(page.locator('#map-dialog')).toBeVisible();
});

Then('player positions should not have been polled', async ({ page }) => {
    const { polls } = await streamScenario(page);
    // Several poll intervals (squaremap.playerRefreshMs) on the page's clock: a page polling beside the stream would have by now
    await page.clock.runFor(5000);
    expect(polls()).toBe(0);
});

When('the page is hidden', async ({ page }) => {
    const scenario = await streamScenario(page);
    // The first connection has ended; wait until the browser's reconnection is open
    await expect.poll(() => scenario.stream.connections()).toBe(2);
    scenario.closed = page.waitForEvent('requestfailed', request => request.url().includes('/stream'));
    await setVisibility(page, 'hidden');
});

Then('the live stream should be closed', async ({ page }) => {
    const { closed } = await streamScenario(page);
    expect(closed).toBeDefined();
    await closed;
});

When('the page is shown again', async ({ page }) => {
    await setVisibility(page, 'visible');
});

Then('the live stream should reconnect', async ({ page }) => {
    const { stream } = await streamScenario(page);
    await expect.poll(() => stream.connections()).toBe(3);
});
