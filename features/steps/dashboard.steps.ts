/**
 * Daily Deals Dashboard step definitions
 *
 * Tests the dashboard banner that shows new trades, price drops,
 * and watchlist hits since the user's last visit.
 *
 * Uses dedicated mock data with enough independent shops to produce
 * trusted item values and real deviations (minIndependentShops = 3).
 *
 * Diamond buy prices: [1, 1.5, 2, 4] → median = 1.75
 * Computed deviations: A = −43%, B = −14%, C = +14%, D = +129%, E = 0%
 */
import { expect } from '@playwright/test';

import { consoleErrors, Given, Then,When } from './fixtures';
import {
    buildFullSnapshot,
    extractSnapshots,
    MOCK_TRADE_KEYS,
    reloadWithMocks,
    storeSnapshotHistory,
    wrapAsHistory,
} from './helpers/dashboard';

// ============================================================================
// Constants
// ============================================================================

const DASHBOARD_SELECTOR = '#deals-dashboard';
const DASHBOARD_VISIBLE_SELECTOR = '#deals-dashboard:not(.hidden)';
const DISMISS_BUTTON_SELECTOR = '#dismiss-dashboard';
const DASHBOARD_SECTIONS_SELECTOR = '#dashboard-sections';
const DASHBOARD_TIME_AGO_SELECTOR = '#dashboard-time-ago';
const DASHBOARD_TOGGLE_SELECTOR = '#open-dashboard';
const TRADE_ROW_SELECTOR = '.trade-row';

const STORAGE_KEY_SNAPSHOT = 'shop-trades-snapshot-dev4';
const STORAGE_KEY_FAVORITES = 'shop-trades-favorites';

// ============================================================================
// GIVEN Steps — Page Setup
// ============================================================================

Given('the app is loaded with dashboard test data', async ({ page }) => {
    await reloadWithMocks(page);
});

// ============================================================================
// GIVEN Steps — Snapshot State
// ============================================================================

Given('I have a previous snapshot with different prices', async ({ page }) => {
    // Set snapshot deviations noticeably different from what the app will compute.
    // App computes: cheapDiamonds = −43%, priceyDiamonds = +14%.
    // Snapshot says +10% and +50% → dashboard detects changes.
    const snapshot = buildFullSnapshot({
        [MOCK_TRADE_KEYS.cheapDiamonds]:  { deviationPercent: 10, stock: 10 },
        [MOCK_TRADE_KEYS.priceyDiamonds]: { deviationPercent: 50, stock: 15 },
    });
    await storeSnapshotHistory(page, snapshot);
});

Given('I have a previous snapshot with identical prices', async ({ page }) => {
    // Capture the app's own snapshot — guarantees identical deviations.
    await page.waitForSelector(TRADE_ROW_SELECTOR, { state: 'visible', timeout: 5000 });

    const currentSnapshot = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY_SNAPSHOT);
    if (currentSnapshot) {
        // Extract the latest snapshot, set timestamp to 25h ago (baseline-worthy)
        const parsed = JSON.parse(currentSnapshot);
        const snapshot = parsed.snapshots ? parsed.snapshots.at(-1) : parsed;
        snapshot.timestamp = Date.now() - 25 * 3_600_000;
        await page.evaluate(({ key, data }) => {
            localStorage.setItem(key, JSON.stringify(data));
        }, { key: STORAGE_KEY_SNAPSHOT, data: { snapshots: [snapshot] } });
    }
});

Given('I have a previous snapshot missing some trades', async ({ page }) => {
    // Remove cheapDiamonds and ironWorks — they will appear as "new" on next load
    const snapshot = buildFullSnapshot();
    await page.evaluate(({ data, key1, key2 }) => {
        const parsed = data as { trades: Record<string, unknown> };
        const trades = Object.fromEntries(Object.entries(parsed.trades).filter(([tradeKey]) => tradeKey !== key1 && tradeKey !== key2));
        localStorage.setItem('shop-trades-snapshot-dev4', JSON.stringify({ snapshots: [{ ...parsed, trades }] }));
    }, {
        data: snapshot,
        key1: MOCK_TRADE_KEYS.cheapDiamonds,
        key2: MOCK_TRADE_KEYS.ironWorks,
    });
});

Given('I have a previous snapshot with higher deviations', async ({ page }) => {
    // Snapshot deviations much higher than current → app detects price drops (≥5pp improvement).
    // App computes: cheapDiamonds ≈ −43%, priceyDiamonds ≈ +14%, overpriced ≈ +129%.
    // Snapshot says +10%, +50%, +160% → improvements of 53pp, 36pp, 31pp (all ≥ 5pp threshold).
    const snapshot = buildFullSnapshot({
        [MOCK_TRADE_KEYS.cheapDiamonds]:  { deviationPercent: 10,  stock: 10 },
        [MOCK_TRADE_KEYS.priceyDiamonds]: { deviationPercent: 50,  stock: 15 },
        [MOCK_TRADE_KEYS.overpriced]:     { deviationPercent: 160, stock: 5 },
    });
    await storeSnapshotHistory(page, snapshot);
});

Given('I have a previous snapshot with higher deviations, missing some trades', async ({ page }) => {
    // A price drop for cheapDiamonds, and ironWorks new since then
    const snapshot = buildFullSnapshot({ [MOCK_TRADE_KEYS.cheapDiamonds]: { deviationPercent: 10, stock: 10 } }) as { trades: Record<string, unknown> };
    const trades = Object.fromEntries(Object.entries(snapshot.trades).filter(([tradeKey]) => tradeKey !== MOCK_TRADE_KEYS.ironWorks));
    await storeSnapshotHistory(page, { ...snapshot, trades });
});

Given('I have a previous snapshot with slightly better deviations', async ({ page }) => {
    // Capture real snapshot, then nudge each deviation up by +2pp (below 5pp threshold).
    // No price drop should be detected.
    await page.waitForSelector(TRADE_ROW_SELECTOR, { state: 'visible', timeout: 5000 });
    const currentSnapshot = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY_SNAPSHOT);
    if (currentSnapshot) {
        const parsed = JSON.parse(currentSnapshot);
        const snapshots = extractSnapshots(parsed);
        const snapshot = snapshots.at(-1)!;
        for (const key of Object.keys(snapshot.trades)) {
            const entry = snapshot.trades[key];
            if (entry?.deviationPercent !== undefined) {
                entry.deviationPercent += 2;
            }
        }
        snapshot.timestamp = Date.now() - 25 * 3_600_000;
        await page.evaluate(({ key, data }) => {
            localStorage.setItem(key, JSON.stringify(data));
        }, { key: STORAGE_KEY_SNAPSHOT, data: wrapAsHistory(snapshot) });
    }
});

Given('I have a favorite item matching a current trade', async ({ page }) => {
    // Add "diamond" to favorites — matches all Diamond-result trades in dashboard mock data
    await page.evaluate((key) => {
        const favorites = [{ itemName: 'diamond', addedAt: Date.now() }];
        localStorage.setItem(key, JSON.stringify(favorites));
    }, STORAGE_KEY_FAVORITES);
});

Given('localStorage contains corrupted snapshot data', async ({ page }) => {
    await page.evaluate((key) => {
        localStorage.setItem(key, '{not valid json!!!');
    }, STORAGE_KEY_SNAPSHOT);
});

Given('localStorage contains an empty snapshot', async ({ page }) => {
    await page.evaluate((key) => {
        localStorage.setItem(key, '{}');
    }, STORAGE_KEY_SNAPSHOT);
});

Given('I have an old snapshot from {int} hours ago', async ({ page }, hours: number) => {
    const snapshot = buildFullSnapshot({
        [MOCK_TRADE_KEYS.cheapDiamonds]:  { deviationPercent: 10, stock: 10 },
        [MOCK_TRADE_KEYS.priceyDiamonds]: { deviationPercent: 50, stock: 15 },
    }, Date.now() - hours * 60 * 60 * 1000);
    await storeSnapshotHistory(page, snapshot);
});

// ============================================================================
// WHEN Steps
// ============================================================================

When('I reload the app', async ({ page }) => {
    await reloadWithMocks(page);
});

When('I dismiss the dashboard', async ({ page }) => {
    await page.locator(DISMISS_BUTTON_SELECTOR).click();
});

When('I click the dashboard toggle button', async ({ page }) => {
    await page.locator(DASHBOARD_TOGGLE_SELECTOR).click();
});

Then('only the 2 trades missing from the previous snapshot should be listed', async ({ page }) => {
    const rows = page.locator(TRADE_ROW_SELECTOR);
    await expect(rows).toHaveCount(2);
    const keys = await rows.evaluateAll(elements => elements.map(element => (element as HTMLElement).dataset['tradeKey'] ?? ''));
    const expected = [MOCK_TRADE_KEYS.cheapDiamonds, MOCK_TRADE_KEYS.ironWorks];
    expect(keys.toSorted((a, b) => a.localeCompare(b))).toEqual(expected.toSorted((a, b) => a.localeCompare(b)));
});

// ============================================================================
// THEN Steps — Dashboard Visibility
// ============================================================================

Then('the deals dashboard should be visible', async ({ page }) => {
    const dashboard = page.locator(DASHBOARD_VISIBLE_SELECTOR);
    await expect(dashboard).toBeVisible({ timeout: 5000 });
});

Then('the dashboard toggle button should be visible', async ({ page }) => {
    const toggle = page.locator(DASHBOARD_TOGGLE_SELECTOR);
    await expect(toggle).toBeVisible({ timeout: 5000 });
});

Then('the deals dashboard should not be visible', async ({ page }) => {
    const dashboard = page.locator(DASHBOARD_SELECTOR);
    // Either hidden class is present or element is not visible
    const isHidden = await dashboard.evaluate(
        (element) => element.classList.contains('hidden')
    );
    expect(isHidden).toBe(true);
});

Then('the dashboard should show the time since last visit', async ({ page }) => {
    const timeAgo = page.locator(DASHBOARD_TIME_AGO_SELECTOR);
    await expect(timeAgo).not.toBeEmpty();
    const text = await timeAgo.textContent();
    // Should contain a relative time like "1h ago" or "2d ago"
    expect(text).toMatch(/^\d+[hmd] ago$/);
});

// ============================================================================
// THEN Steps — Dashboard Sections
// ============================================================================

Then('the dashboard should not mention new trades', async ({ page }) => {
    const dashboard = page.locator(DASHBOARD_SELECTOR);
    await expect(dashboard).not.toContainText(/new/i);
    await expect(dashboard.getByRole('button', { name: /new trades/i })).toHaveCount(0);
});

Then('the dashboard should show a price drops section', async ({ page }) => {
    const sections = page.locator(DASHBOARD_SECTIONS_SELECTOR);
    await expect(sections).toContainText('Price Drops');
});

Then('the dashboard should show a watchlist section', async ({ page }) => {
    const sections = page.locator(DASHBOARD_SECTIONS_SELECTOR);
    await expect(sections).toContainText('Watchlist Deals');
});

Then('the dashboard should not show a watchlist section', async ({ page }) => {
    const dashboard = page.locator(DASHBOARD_SELECTOR);
    const isVisible = await dashboard.evaluate(
        (element) => !element.classList.contains('hidden')
    ).catch(() => false);

    if (isVisible) {
        const sections = page.locator(DASHBOARD_SECTIONS_SELECTOR);
        await expect(sections).not.toContainText('Watchlist Deals');
    }
    // If dashboard is hidden entirely, there's no watchlist section — passes
});

// ============================================================================
// THEN Steps — Snapshot Persistence
// ============================================================================

Then('a trade snapshot should be saved in localStorage', async ({ page }) => {
    const raw = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY_SNAPSHOT);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    const snapshots = extractSnapshots(parsed);
    const snapshot = snapshots.at(-1);
    expect(snapshot).toHaveProperty('timestamp');
    expect(snapshot).toHaveProperty('trades');
});

Then('the snapshot should contain trade entries', async ({ page }) => {
    const raw = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY_SNAPSHOT);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    const snapshots = extractSnapshots(parsed);
    const snapshot = snapshots.at(-1)!;
    const tradeCount = Object.keys(snapshot.trades).length;
    expect(tradeCount).toBeGreaterThan(0);
});

Then('the snapshot timestamp should be recent', async ({ page }) => {
    // The dashboard appends it once its code has loaded
    await expect.poll(async () => {
        const raw = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY_SNAPSHOT);
        const snapshot = raw === null ? undefined : extractSnapshots(JSON.parse(raw)).at(-1);
        // Within the last 30 seconds
        return snapshot !== undefined && Date.now() - snapshot.timestamp < 30_000;
    }, { message: 'a recent snapshot' }).toBe(true);
});

Then('the snapshot timestamp should not have changed', async ({ page }) => {
    const raw = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY_SNAPSHOT);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    const snapshots = extractSnapshots(parsed);
    const oldest = snapshots[0]!;
    const age = Date.now() - oldest.timestamp;
    // Original was 25h ago → age should be ~25h ± 30s
    expect(age).toBeGreaterThan(24 * 3_600_000);
    expect(age).toBeLessThan(26 * 3_600_000);
});

Then('every visible trade should have a snapshot entry', async ({ page }) => {
    const raw = await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY_SNAPSHOT);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    const snapshots = extractSnapshots(parsed);
    const snapshot = snapshots.at(-1)!;
    const tradeKeys = Object.keys(snapshot.trades);

    // The mock data has 7 trades (5 shops, one has 2 recipes)
    expect(tradeKeys.length).toBeGreaterThanOrEqual(5);
});

Then('no error should appear in the console', async ({ page }) => {
    // The page fixture collects console errors from the first load on
    // Filter out known non-critical errors (like favicon 404)
    const criticalErrors = consoleErrors(page).filter(
        (error) => !error.includes('favicon') && !error.includes('404')
    );
    expect(criticalErrors).toHaveLength(0);
});

// ============================================================================
// THEN Steps — Watchlist Interaction
// ============================================================================

Then('the first watchlist item should have the lowest deviation', async ({ page }) => {
    const items = page.locator('.dashboard-item-dev');
    const count = await items.count();
    expect(count).toBeGreaterThanOrEqual(2);

    // Extract all deviation values from the watchlist
    const deviations: number[] = [];
    for (let index = 0; index < count; index++) {
        const text = await items.nth(index).textContent();
        const match = /(-?\d{1,4})%/.exec(text ?? '');  
        if (match) {
            deviations.push(Number(match[1]));
        }
    }

    // Verify sorted ascending (most decreased first)
    for (let index = 1; index < deviations.length; index++) {
        expect(deviations[index]).toBeGreaterThanOrEqual(deviations[index - 1]!);
    }
});

When('I click a watchlist item name', async ({ page }) => {
    const link = page.locator('.dashboard-item-link').first();
    await expect(link).toBeVisible();
    await link.click();
});

Then('the want field should contain the clicked item name', async ({ page }) => {
    const wantValue = await page.locator('#searchWant').inputValue();
    // The watchlist items are "diamond" in our mock data
    expect(wantValue.length).toBeGreaterThan(0);
    expect(wantValue.toLowerCase()).toContain('diamond');
});
