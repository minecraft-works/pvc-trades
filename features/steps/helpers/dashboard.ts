/**
 * Dashboard test data and snapshot helpers for the dashboard step files.
 *
 * Diamond buy prices: [1, 1.5, 2, 4] → median = 1.75
 * Computed deviations: A = −43%, B = −14%, C = +14%, D = +129%, E = 0%
 */
import type { Page } from '@playwright/test';
import { expect } from '@playwright/test';

import { mockConfigRoute } from '../../../tests/helpers/test-config';
import { setupColoredTileMocks } from '../../../tests/helpers/tile-map-mocks';

// ============================================================================
// Dashboard-specific mock data
// ============================================================================

/**
 * Mock shops with enough Diamond↔Emerald trades to satisfy minIndependentShops = 3.
 * All shops are >16 blocks apart (independent).
 *
 * Trade keys (after formatName): x,y,z,world,resultName,costName|resultAmount:costAmount
 */
const DASHBOARD_SHOP_DATA = {
    data: [
        {
            shopName: 'Cheap Diamonds',
            shopOwner: 'Owner1',
            location: '100.0, 64.0, 200.0',
            world: 'World',
            recipes: [{
                resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 1 },
                item1: { type: 'EMERALD', name: 'Emerald', amount: 1 },
                stock: 10
            }]
        },
        {
            shopName: 'Fair Diamonds',
            shopOwner: 'Owner2',
            location: '300.0, 64.0, 400.0',
            world: 'World',
            recipes: [{
                resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 2 },
                item1: { type: 'EMERALD', name: 'Emerald', amount: 3 },
                stock: 20
            }]
        },
        {
            shopName: 'Pricey Diamonds',
            shopOwner: 'Owner3',
            location: '600.0, 64.0, 100.0',
            world: 'World',
            recipes: [{
                resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 1 },
                item1: { type: 'EMERALD', name: 'Emerald', amount: 2 },
                stock: 15
            }]
        },
        {
            shopName: 'Iron Works',
            shopOwner: 'Owner4',
            location: '800.0, 64.0, 400.0',
            world: 'World',
            recipes: [{
                resultItem: { type: 'IRON_INGOT', name: 'Iron Ingot', amount: 16 },
                item1: { type: 'EMERALD', name: 'Emerald', amount: 1 },
                stock: 64
            }]
        },
        {
            shopName: 'Overpriced Shop',
            shopOwner: 'Owner5',
            location: '900.0, 64.0, 300.0',
            world: 'World',
            recipes: [{
                resultItem: { type: 'DIAMOND', name: 'Diamond', amount: 1 },
                item1: { type: 'EMERALD', name: 'Emerald', amount: 4 },
                stock: 5
            }]
        }
    ]
};

/**
 * Trade keys matching DASHBOARD_SHOP_DATA after formatName() processing.
 * Format: x,y,z,world,resultName,costName|resultAmount:costAmount
 */
export const MOCK_TRADE_KEYS = {
    cheapDiamonds:  '100,64,200,World,Diamond,Emerald|1:1',    // deviation ≈ −43%
    fairDiamonds:   '300,64,400,World,Diamond,Emerald|2:3',    // deviation ≈ −14%
    priceyDiamonds: '600,64,100,World,Diamond,Emerald|1:2',    // deviation ≈ +14%
    ironWorks:      '800,64,400,World,Iron ingot,Emerald|16:1', // deviation ≈ 0%
    overpriced:     '900,64,300,World,Diamond,Emerald|1:4',    // deviation ≈ +129%
};

// ============================================================================
// Helpers
// ============================================================================

/**
 * Set up data.json & config.json mocks using dashboard-specific shop data.
 * @param page
 */
async function setupDashboardMock(page: Page): Promise<void> {
    await mockConfigRoute(page);

    await page.route('**/data.json', async (route) => {
        await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(DASHBOARD_SHOP_DATA)
        });
    });
}

/**
 * Create a complete snapshot matching all trades in the dashboard mock data.
 * Default deviations are arbitrary; use overrides for specific test scenarios.
 * @param overrides
 * @param timestampOverride
 */
export function buildFullSnapshot(overrides: Record<string, { deviationPercent?: number; stock?: number }> = {}, timestampOverride?: number): object {
    const baseTrades: Record<string, { deviationPercent?: number; stock?: number }> = {
        [MOCK_TRADE_KEYS.cheapDiamonds]:  { deviationPercent: -43, stock: 10 },
        [MOCK_TRADE_KEYS.fairDiamonds]:   { deviationPercent: -14, stock: 20 },
        [MOCK_TRADE_KEYS.priceyDiamonds]: { deviationPercent: 14,  stock: 15 },
        [MOCK_TRADE_KEYS.ironWorks]:      { deviationPercent: 0,   stock: 64 },
        [MOCK_TRADE_KEYS.overpriced]:     { deviationPercent: 129, stock: 5 },
    };

    for (const [key, value] of Object.entries(overrides)) {
        baseTrades[key] = { ...baseTrades[key], ...value };
    }

    return {
        timestamp: timestampOverride ?? Date.now() - 25 * 3_600_000, // 25 hours ago (baseline-worthy)
        trades: baseTrades,
    };
}

/**
 * Wrap a snapshot in the rolling history format for localStorage.
 * @param snapshot
 */
export function wrapAsHistory(snapshot: object): object {
    return { snapshots: [snapshot] };
}

/**
 * Extract expanded snapshots from any stored format.
 * Handles compact `{ keys, snapshots: [{ t, v }] }`,
 * history `{ snapshots: [{ timestamp, trades }] }`,
 * and legacy single `{ timestamp, trades }`.
 * @param parsed
 */
export function extractSnapshots(parsed: Record<string, unknown>): { timestamp: number; trades: Record<string, { deviationPercent?: number; stock: number }> }[] {
    // Compact format: { keys: string[], snapshots: [{ t, v }] }
    if (Array.isArray(parsed['keys']) && Array.isArray(parsed['snapshots'])) {
        const keys = parsed['keys'] as string[];
        return (parsed['snapshots'] as { t: number; v: [number | null, number][] }[]).map((cs) => {
            const trades: Record<string, { deviationPercent?: number; stock: number }> = {};
            for (const [index, key] of keys.entries()) {
                const value = cs.v[index];
                if (value) {
                    const [deviationPercent, stock] = value;
                    trades[key] = deviationPercent === null ? { stock } : { deviationPercent, stock };
                }
            }
            return { timestamp: cs.t, trades };
        });
    }

    // History format: { snapshots: [{ timestamp, trades }] }
    if (Array.isArray(parsed['snapshots'])) {
        return parsed['snapshots'] as { timestamp: number; trades: Record<string, { deviationPercent?: number; stock: number }> }[];
    }

    // Legacy single: { timestamp, trades }
    return [parsed as unknown as { timestamp: number; trades: Record<string, { deviationPercent?: number; stock: number }> }];
}

/**
 * Store a snapshot in localStorage using the rolling history format.
 * @param page
 * @param snapshot
 */
export async function storeSnapshotHistory(page: Page, snapshot: object): Promise<void> {
    await page.evaluate((data) => {
        localStorage.setItem('shop-trades-snapshot-dev4', JSON.stringify(data));
    }, wrapAsHistory(snapshot));
}

/**
 * Reload the page with dashboard mocks applied.
 * @param page
 */
export async function reloadWithMocks(page: Page): Promise<void> {
    await setupColoredTileMocks(page);
    await setupDashboardMock(page);
    await page.goto('/');
    await page.waitForSelector('.search-container', { state: 'visible' });
    await page.waitForSelector('.trade-row', { state: 'visible', timeout: 10_000 });
    // The dashboard loads on demand after the rows show: a first visit saves its snapshot then
    await expect.poll(() => page.evaluate(() => localStorage.getItem('shop-trades-snapshot-dev4')), { message: 'saved snapshot' }).not.toBeNull();
}
