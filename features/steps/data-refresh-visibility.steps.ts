/**
 * Shop data refresh while the tab is hidden, and refreshes that never
 * overlap (features/data-refresh.feature). Requests are counted by the
 * page.route handlers of the dynamic shop data mock and, to be sure none is
 * still on its way, by the page's own fetch calls; time moves on Playwright's
 * clock.
 */
import type { Page, Route } from '@playwright/test';
import { expect } from '@playwright/test';

import { SHOPS_OR_DATA_ROUTE_REGEX } from '../../tests/helpers/endpoints';
import { Given, Then, When } from './fixtures';
import { dataMockOf } from './helpers/dynamic-data';

type Visibility = 'hidden' | 'shown';

/** Shop data requests counted by a route and fetch calls the page made, at a moment */
interface RequestMark {
    readonly answered: number;
    readonly called: number;
}

const visibilityMarks = new WeakMap<Page, Map<Visibility, RequestMark>>();

/** Shop data requests held while the server does not answer */
interface StalledServer {
    answering: boolean;
    requests: number;
    readonly called: number;
    readonly held: Route[];
}

const stalledServers = new WeakMap<Page, StalledServer>();

/**
 * Count the page's fetch calls of the shop data from now on. A call is counted
 * as it is made, so, unlike a route, it is never still on its way.
 * @param page
 * @returns The calls counted so far
 */
async function shopDataFetchCalls(page: Page): Promise<number> {
    return page.evaluate((source) => {
        const counted = globalThis as typeof globalThis & { __shopDataFetchCalls?: number };
        if (counted.__shopDataFetchCalls === undefined) {
            counted.__shopDataFetchCalls = 0;
            const pattern = new RegExp(source);
            const original = fetch;
            globalThis.fetch = (input, init) => {
                const url = input instanceof Request ? input.url : String(input);
                if (pattern.test(url)) { counted.__shopDataFetchCalls = (counted.__shopDataFetchCalls ?? 0) + 1; }
                return original(input, init);
            };
        }
        return counted.__shopDataFetchCalls;
    }, SHOPS_OR_DATA_ROUTE_REGEX.source);
}

/**
 * Check that exactly `count` shop data requests were made since a mark
 * @param page
 * @param options - The count, the page's fetch calls at the mark, the route's count since it
 * @param options.count
 * @param options.calledAtMark
 * @param options.answered
 * @param options.since
 */
async function expectRequests(page: Page, options: { count: number; calledAtMark: number; answered: () => number; since: string }): Promise<void> {
    const { count, calledAtMark, answered, since } = options;
    await expect.poll(answered, { message: `shop data requests since ${since}` }).toBe(count);
    expect(await shopDataFetchCalls(page) - calledAtMark, `shop data fetch calls since ${since}`).toBe(count);
}

/**
 * Hide or show the tab as the browser does: the state, then the event.
 * @param page
 * @param visibility
 */
async function setVisibility(page: Page, visibility: Visibility): Promise<void> {
    const marks = visibilityMarks.get(page) ?? new Map<Visibility, RequestMark>();
    visibilityMarks.set(page, marks);
    marks.set(visibility, { answered: dataMockOf(page).fetchCount, called: await shopDataFetchCalls(page) });
    await page.evaluate((state) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
        document.dispatchEvent(new Event('visibilitychange'));
    }, visibility === 'hidden' ? 'hidden' : 'visible');
}

function stalledServerOf(page: Page): StalledServer {
    const server = stalledServers.get(page);
    if (!server) { throw new Error('The shop data server was not stopped'); }
    return server;
}

/**
 * The game's item type of a name: "Blaze Rod" is BLAZE_ROD
 * @param name
 */
function itemType(name: string): string {
    return name.toUpperCase().replaceAll(' ', '_');
}

Given('the shop data server stops answering', async ({ page }) => {
    const server: StalledServer = { answering: false, requests: 0, called: await shopDataFetchCalls(page), held: [] };
    stalledServers.set(page, server);
    // Registered last, so it sees every request first; answered ones go on to the data mock
    await page.route(SHOPS_OR_DATA_ROUTE_REGEX, async (route) => {
        server.requests++;
        if (server.answering) {
            await route.fallback();
        } else {
            server.held.push(route);
        }
    });
});

Given('the shop data now lists {string} for {int} {string}', ({ page }, item: string, price: number, currency: string) => {
    dataMockOf(page).addTrade(item, itemType(item), currency, itemType(currency), price);
});

When('the tab is hidden', async ({ page }) => {
    await setVisibility(page, 'hidden');
});

When('the tab is shown again', async ({ page }) => {
    await setVisibility(page, 'shown');
});

When('the shop data server answers again', async ({ page }) => {
    const server = stalledServerOf(page);
    // A refresh asked for now shares the one waiting (no request of its own) and ends with it
    const finished = page.evaluate(() => globalThis.refreshShopData());
    server.answering = true;
    for (const route of server.held.splice(0)) { await route.fallback(); }
    await finished;
});

Then('the shop data should have been requested {int} time(s) since the tab was {word}', async ({ page }, count: number, visibility: string) => {
    if (visibility !== 'hidden' && visibility !== 'shown') { throw new Error(`The tab is hidden or shown, not ${visibility}`); }
    const mark = visibilityMarks.get(page)?.get(visibility);
    if (!mark) { throw new Error(`The tab was never ${visibility}`); }
    await expectRequests(page, { count, calledAtMark: mark.called, answered: () => dataMockOf(page).fetchCount - mark.answered, since: `the tab was ${visibility}` });
});

Then('{int} shop data request(s) should be waiting for an answer', async ({ page }, count: number) => {
    const server = stalledServerOf(page);
    await expectRequests(page, { count, calledAtMark: server.called, answered: () => server.requests, since: 'the server stopped answering' });
    expect(server.held, 'shop data requests waiting').toHaveLength(count);
});

Then('the shop data should have been requested {int} time(s) since the server stopped answering', async ({ page }, count: number) => {
    const server = stalledServerOf(page);
    await expectRequests(page, { count, calledAtMark: server.called, answered: () => server.requests, since: 'the server stopped answering' });
});
