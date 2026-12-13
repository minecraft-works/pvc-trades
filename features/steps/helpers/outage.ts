/**
 * Requests a scenario makes fail until "the connection is back": each failure
 * is a route of its own, removed again without touching the mocks under it
 */
import type { Page, Route } from '@playwright/test';

/** What a page fails, until the connection is back */
const failing = new WeakMap<Page, { readonly url: RegExp | string; readonly handler: (route: Route) => Promise<void> }[]>();

/**
 * Make matching requests fail: a later route wins over the mocks before it
 * @param page - Page
 * @param url - What fails
 * @param handler - How it fails; `route.fallback()` lets a request through to the mocks
 */
export async function failUntilBack(page: Page, url: RegExp | string, handler: (route: Route) => Promise<void>): Promise<void> {
    await page.route(url, handler);
    failing.set(page, [...(failing.get(page) ?? []), { url, handler }]);
}

/**
 * Let every request through again
 * @param page - Page
 */
export async function connectionBack(page: Page): Promise<void> {
    for (const { url, handler } of failing.get(page) ?? []) { await page.unroute(url, handler); }
    failing.delete(page);
}
