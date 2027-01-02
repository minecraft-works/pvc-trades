/**
 * Step definitions for the error, touch and keyboard scenarios of several
 * features (the Definition of done in AGENTS.md): the help, the exchange
 * rates, device sync, Back, the data refresh, accessibility, the anonymous
 * reports, the storage cleanup, map art and the game's position
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX, TELEMETRY_ROUTE_PATTERN } from '../../tests/helpers/endpoints';
import { leavePage } from '../../tests/helpers/telemetry';
import { Given, Then, When } from './fixtures';
import { failUntilBack } from './helpers/outage';
import { ensureOpen } from './helpers/sync';
import { swipe } from './helpers/touch';

/** Enough Tab presses to reach any control of a dialog */
const MAX_TABS = 20;

/** Enough Tab presses to reach the trades from the top of the page */
const MAX_PAGE_TABS = 40;

When('I try to open the help', async ({ page }) => {
    await page.locator('#open-help').click();
});

// ============================================================================
// Exchange rates
// ============================================================================

When('I type {string} with the keyboard', async ({ page }, text: string) => {
    await page.keyboard.type(text);
});

Then('the focus should be on the exchange rates\' {string}', async ({ page }, control: string) => {
    const dialog = page.locator('#rates-dialog');
    const controls: Readonly<Record<string, string>> = { body: '#rates-body', amount: '#rates-amount', currency: '#rates-source' };
    const selector = controls[control];
    await expect(selector === undefined ? dialog.getByRole('radio', { name: control, exact: true }) : dialog.locator(selector)).toBeFocused();
});

Then('the exchange rates dialog should be closed, its button focused', async ({ page }) => {
    await expect(page.locator('#rates-dialog')).toBeHidden();
    await expect(page.locator('#open-rates')).toBeFocused();
});

// ============================================================================
// Device sync
// ============================================================================

When('I open Sync on my phone with the keyboard', async ({ phone, syncServer }) => {
    await ensureOpen(phone, syncServer);
    await phone.locator('#open-sync').focus();
    await phone.keyboard.press('Enter');
    await expect(phone.locator('#sync-dialog')).toBeVisible();
});

When('I tab to the pairing code field on my phone, type that code and press Enter', async ({ phone, syncServer }) => {
    const field = phone.locator('#sync-code-input');
    await expect(field).toBeVisible();
    for (let presses = 0; presses < MAX_TABS && !await field.evaluate(element => element === document.activeElement); presses++) {
        await phone.keyboard.press('Tab');
    }
    await expect(field).toBeFocused();
    await phone.keyboard.type(syncServer.lastCode);
    await phone.keyboard.press('Enter');
});

Then('the focus should still be in Sync on my phone', async ({ phone }) => {
    await expect(phone.locator('#sync-dialog')).toBeVisible();
    await expect.poll(() => phone.evaluate(() => document.activeElement?.closest('#sync-dialog') !== null)).toBe(true);
});

// ============================================================================
// Back
// ============================================================================

When('I swipe the trades halfway down on a phone on its side', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(page.locator('.trade-row').first()).toBeVisible();
    const scrollable = await page.evaluate(() => document.documentElement.scrollHeight - globalThis.innerHeight);
    expect(scrollable).toBeGreaterThan(100);
    // From low in the window up, in the trades: the finger pushes the page down
    await swipe(page, { x: 600, y: 360 }, { x: 600, y: 360 - Math.min(250, Math.round(scrollable / 2)) });
    // Let the page come to rest, then note where
    let last = -1;
    await expect.poll(async () => {
        const now = await page.evaluate(() => globalThis.scrollY);
        const still = now === last;
        last = now;
        return still && now > 0;
    }, { intervals: [100] }).toBe(true);
    await page.evaluate(() => { Object.assign(globalThis, { __leftAt: globalThis.scrollY }); });
});

When('I tap the trade row in the middle of the window', async ({ page }) => {
    // Where the page is: a locator's tap would scroll the row into view first
    const cell = await page.evaluate(() => {
        const row = document.elementFromPoint(globalThis.innerWidth / 2, globalThis.innerHeight * 0.75)?.closest<HTMLElement>('.trade-row');
        const box = row?.querySelector('.distance')?.getBoundingClientRect();
        return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    });
    if (!cell) { throw new Error('No trade row with a distance in the middle of the window'); }
    await page.touchscreen.tap(cell.x, cell.y);
});

// ============================================================================
// Data refresh
// ============================================================================

/** The trade row a scenario focused, by its trade key */
const focusedTrade = new WeakMap<Page, string>();

/**
 * The trade key of the focused row
 * @param page - Page
 * @returns Its key, or undefined when no trade row has the focus
 */
function focusedRowKey(page: Page): Promise<string | undefined> {
    return page.evaluate(() => document.activeElement?.closest<HTMLElement>('.trade-row')?.dataset['tradeKey']);
}

When('I move down to trade row {int} with the keyboard', async ({ page }, number: number) => {
    await page.locator('#searchWant').focus();
    for (let row = 0; row < number; row++) { await page.keyboard.press('ArrowDown'); }
    await expect(page.locator('.trade-row').nth(number - 1)).toBeFocused();
    const key = await focusedRowKey(page);
    if (key === undefined) { throw new Error('No trade row has the focus'); }
    focusedTrade.set(page, key);
});

Then('that trade row should still have the focus, now as row {int}', async ({ page }, number: number) => {
    const key = focusedTrade.get(page);
    await expect.poll(() => focusedRowKey(page)).toBe(key);
    await expect(page.locator('.trade-row').nth(number - 1)).toBeFocused();
});

Then('trade row {int} should have the focus', async ({ page }, number: number) => {
    await expect(page.locator('.trade-row').nth(number - 1)).toBeFocused();
});

// ============================================================================
// Accessibility
// ============================================================================

/** Where the Tab key stopped: what it was, whether it was in sight and showed a focus ring */
interface TabStop {
    readonly what: string;
    readonly inSight: boolean;
    readonly ring: boolean;
    readonly tradeRow: boolean;
}

const tabStops = new WeakMap<Page, TabStop[]>();

Then('the page should have no accessibility violations, target sizes included', async ({ page }) => {
    const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
        // As in accessibility.steps.ts: the game's muted colours are a choice
        .disableRules(['color-contrast'])
        .analyze();
    const found = results.violations.map(violation => `${violation.id}: ${violation.nodes.map(node => node.html).join(', ')}`);
    expect(found).toEqual([]);
});

/**
 * Where the focus is, as a Tab stop
 * @param page - Page
 * @returns What has the focus, whether it is in sight and shows where the focus is
 */
function readTabStop(page: Page): Promise<TabStop> {
    return page.evaluate(() => {
        const element = document.activeElement;
        if (!(element instanceof HTMLElement) || element === document.body) { return { what: 'the page body', inSight: false, ring: false, tradeRow: false }; }
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        const probe = document.createElement('span');
        probe.style.color = 'var(--color-accent)';
        document.body.append(probe);
        const accent = getComputedStyle(probe).color;
        probe.remove();
        // A text field shows the focus with its caret and the accent border of the field or its box
        const field = element.matches('input, textarea')
            && [element, element.parentElement, element.parentElement?.parentElement].some(node => node instanceof HTMLElement && getComputedStyle(node).borderTopColor === accent);
        return {
            what: element.id === '' ? `${element.tagName.toLowerCase()}.${element.className}` : `#${element.id}`,
            inSight: element.checkVisibility() && box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < globalThis.innerHeight,
            ring: (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none' || field,
            tradeRow: element.classList.contains('trade-row'),
        };
    });
}

When('I press Tab from the Buying field until a trade row has the focus', async ({ page }) => {
    // The page opens with the focus in the Buying field, the first control of the page
    await page.locator('#searchWant').focus();
    const stops: TabStop[] = [await readTabStop(page)];
    while (stops.length < MAX_PAGE_TABS && stops.at(-1)?.tradeRow !== true) {
        await page.keyboard.press('Tab');
        stops.push(await readTabStop(page));
    }
    tabStops.set(page, stops);
    expect(stops.at(-1)?.what).toBe('div.trade-row');
});

Then('every control the focus stopped on should have been in sight and shown a focus ring', ({ page }) => {
    const stops = tabStops.get(page) ?? [];
    expect(stops.length).toBeGreaterThan(1);
    expect(stops.filter(stop => !stop.inSight || !stop.ring)).toEqual([]);
});

Then('the focus should have stopped on {string}, {string} and {string} on the way', ({ page }, first: string, second: string, third: string) => {
    const reached = (tabStops.get(page) ?? []).map(stop => stop.what);
    expect(reached).toEqual(expect.arrayContaining([first, second, third].map(id => `#${id}`)));
});

Given('the shop data can\'t be loaded', async ({ page }) => {
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, route => route.abort('internetdisconnected'));
});

Then('the page should announce {string} with a Retry button', async ({ page }, message: string) => {
    const alert = page.getByRole('alert').filter({ hasText: message });
    await expect(alert).toBeVisible();
    await expect(alert.getByRole('button', { name: 'Retry' })).toBeVisible();
});

// ============================================================================
// Anonymous reports
// ============================================================================

/** The reports the telemetry Worker received, per page */
const workerReports = new WeakMap<Page, number>();

Given('the telemetry Worker fails every report', async ({ page }) => {
    workerReports.set(page, 0);
    await page.route(TELEMETRY_ROUTE_PATTERN, (route) => {
        workerReports.set(page, (workerReports.get(page) ?? 0) + 1);
        return route.fulfill({ status: 503, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    // The reporter sends as the page hides, at once: counted in the page, a second send can't be missed
    await page.evaluate(() => {
        const send = navigator.sendBeacon.bind(navigator);
        Object.assign(globalThis, { __reportsSent: 0 });
        navigator.sendBeacon = (url, data) => {
            Object.assign(globalThis, { __reportsSent: Number(Reflect.get(globalThis, '__reportsSent')) + 1 });
            return send(url, data);
        };
    });
});

When('I come back to the page and leave it again', async ({ page }) => {
    await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
    });
    await leavePage(page);
});

Then('the telemetry Worker should have been sent {int} report(s)', async ({ page }, count: number) => {
    await expect.poll(() => workerReports.get(page)).toBe(count);
    expect(await page.evaluate(() => Number(Reflect.get(globalThis, '__reportsSent')))).toBe(count);
});

Then('the trades still show, with no message', async ({ page }) => {
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await expect(page.locator('#toast-region .toast')).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
});

When('I switch to another app on my phone', async ({ page }) => {
    // Only hidden: a phone's browser keeps the page, and fires no pagehide
    await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
    });
});

Then('one anonymous report should be sent, from a touch screen', async ({ telemetryBeacons }) => {
    await expect.poll(() => telemetryBeacons.length).toBe(1);
    const report: unknown = JSON.parse(telemetryBeacons[0] ?? '{}');
    expect(report).toMatchObject({ d: 'm', e: [expect.objectContaining({ t: 'err' })] });
});

// ============================================================================
// Storage cleanup
// ============================================================================

Given('the browser blocks the site\'s stored data', async ({ page }) => {
    // As Chrome does with cookies blocked for the site: reading localStorage throws
    await page.addInitScript(() => {
        Object.defineProperty(globalThis, 'localStorage', {
            configurable: true,
            get: () => { throw new DOMException('Access is denied for this document.', 'SecurityError'); },
        });
    });
});

// ============================================================================
// Map art
// ============================================================================

/** A picture's address at the history Worker */
const MAP_ART_PICTURE = /pvc-history\.minecraft-works\.workers\.dev\/map-art\/[0-9a-f]{64}$/u;

Given('the pictures can\'t be had until the connection is back', async ({ page }) => {
    await failUntilBack(page, MAP_ART_PICTURE, route => route.abort('internetdisconnected'));
});

Then('the {int} photos stop waiting, marked as pictures that couldn\'t be had', async ({ page }, count: number) => {
    await expect(page.locator('#map-art-page canvas.map-art-thumb.map-art-failed')).toHaveCount(count);
    await expect(page.locator('#map-art-page canvas.map-art-thumb[data-shown]')).toHaveCount(count);
});

Then('the {int} photos show their pictures', async ({ page }, count: number) => {
    await expect(page.locator('#map-art-page canvas.map-art-thumb[data-shown]:not(.map-art-failed)')).toHaveCount(count);
    await expect(page.locator('#map-art-page canvas.map-art-thumb.map-art-failed')).toHaveCount(0);
});

// ============================================================================
// The game's position
// ============================================================================

When('this browser loses its connection to the sync server', ({ page, syncServer }) => {
    // Only the sync server: the map server still answers
    syncServer.disconnect(page);
});

When('this browser\'s connection to the sync server is back', async ({ page, syncServer }) => {
    syncServer.reconnect(page);
    // The browser says it is online: the sync socket opens at once rather than at its next try
    await page.evaluate(() => { globalThis.dispatchEvent(new Event('online')); });
});

Then('its tooltip should be whole on the screen', async ({ page }) => {
    const tooltip = page.locator('.nav-look-tooltip');
    await expect(tooltip).toBeVisible();
    const box = await tooltip.boundingBox();
    const screen = page.viewportSize();
    if (!box || !screen) { throw new Error('No tooltip or screen to measure'); }
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(screen.width);
    expect(box.y + box.height).toBeLessThanOrEqual(screen.height);
});

When('I tap the navigation map away from the shop', async ({ page }) => {
    const map = await page.locator('#nav-dialog .leaflet-container').first().boundingBox();
    const tooltip = await page.locator('.nav-look-tooltip').boundingBox();
    if (!map || !tooltip) { throw new Error('No navigation map or tooltip to tap beside'); }
    // Low in the map, halfway between the tooltip (or the markers around the player in its middle) and its foot
    const top = Math.max(tooltip.y + tooltip.height, map.y + map.height * 0.6);
    await page.touchscreen.tap(map.x + map.width / 2, (top + map.y + map.height) / 2);
});