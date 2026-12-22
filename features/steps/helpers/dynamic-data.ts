import type { Page } from '@playwright/test';

import type { DynamicDataMock } from '../../../tests/helpers/data-refresh-mocks';

const dataMocks = new WeakMap<Page, DynamicDataMock>();

/**
 * Remember the dynamic shop data mock of a page, for the steps that change the data later.
 * @param page
 * @param mock
 */
export function setDataMock(page: Page, mock: DynamicDataMock): void {
    dataMocks.set(page, mock);
}

/**
 * The dynamic shop data mock of a page.
 * @param page
 */
export function dataMockOf(page: Page): DynamicDataMock {
    const mock = dataMocks.get(page);
    if (!mock) { throw new Error('The dynamic data mock is not set up'); }
    return mock;
}

/**
 * Refresh the shop data the app shows: the mock serves the new data from now on
 * @param page - Page
 * @param data - The new shop data
 */
export async function refreshShopDataWith(page: Page, data: unknown): Promise<void> {
    await page.route('**/data.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) }));
    await page.evaluate(() => globalThis.refreshShopData());
}
