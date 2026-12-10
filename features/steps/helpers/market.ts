/**
 * Shop data built from offers, one shop each: for scenarios about prices
 * across shops (Deal %, exchange rates) that need several independent shops.
 */
import { expect, type Page } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../../tests/helpers/test-config';

/** An item stack of the shop data */
export interface MockItem {
    readonly type: string;
    readonly name: string;
    readonly amount: number;
    readonly enchant?: Readonly<Record<string, number>>;
}

/** Amount and item type, or a named item such as a server coin */
export type MockStack = readonly [number, string] | MockItem;

/** Shop data in the feed's shape */
export interface ShopData {
    readonly data: readonly Record<string, unknown>[];
}

let shopCount = 0;

/** Number the shops from 1 again, for a new market */
export function resetShops(): void {
    shopCount = 0;
}

const item = (stack: MockStack): MockItem => ('type' in stack ? stack : { type: stack[1], amount: stack[0], name: '' });

/**
 * A shop of its own (another owner, 300 blocks from the previous one) with one offer
 * @param gives - What the shop gives
 * @param takes - What it takes
 * @param stock - Times the shop can make the trade
 * @returns Shop data entry
 */
export function shop(gives: MockStack, takes: MockStack, stock = 10): Record<string, unknown> {
    shopCount++;
    return {
        shopName: `Shop ${String(shopCount)}`,
        shopOwner: `Owner ${String(shopCount)}`,
        location: `${String(shopCount * 300)}.0, 64.0, 0.0`,
        world: 'World',
        recipes: [{ resultItem: item(gives), item1: item(takes), stock }],
    };
}

/**
 * The same offer at several shops
 * @param count - Number of shops
 * @param gives - What each shop gives
 * @param takes - What each shop takes
 * @returns Shop data entries
 */
export const shops = (count: number, gives: MockStack, takes: MockStack): Record<string, unknown>[] =>
    Array.from({ length: count }, () => shop(gives, takes));

/**
 * Serve the shop data and open the app
 * @param page - Page
 * @param data - Shop data
 */
export async function openWithShops(page: Page, data: ShopData): Promise<void> {
    await mockConfigRoute(page);
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async route => {
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    });
    await page.goto('./');
    await expect(page.locator('.trade-row').first()).toBeVisible({ timeout: 10_000 });
}
