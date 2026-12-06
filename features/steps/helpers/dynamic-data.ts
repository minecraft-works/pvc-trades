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
