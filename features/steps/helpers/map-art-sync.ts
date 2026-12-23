/**
 * A browser paired with a trusted account, against a mocked sync Worker that
 * takes every map art change (ADR-049 sections 11 and 15) and records it
 */
import type { Page } from '@playwright/test';

import { SYNC_ROUTE_PATTERN, SYNC_SOCKET_ROUTE_PATTERN, SYNC_URL } from '../../../tests/helpers/endpoints';
import { mockConfigRoute } from '../../../tests/helpers/test-config';
import { HISTORY_URL } from './map-art';

export const SYNC_CORS_HEADERS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'POST, DELETE' };

/** What the sync Worker was sent: the saved pieces' bodies, the removed keys, the moves between groups and the stack changes */
export interface SyncRequests {
    readonly saved: unknown[];
    readonly removed: string[];
    /** Maps moved between groups made by hand */
    readonly grouped: { readonly maps: readonly string[]; readonly to?: string }[];
    /** Photos stacked by hand, set apart, or given back to the automatic stacks */
    readonly stacked: { readonly photos: readonly string[]; readonly to?: string }[];
}

const requests = new WeakMap<Page, SyncRequests>();

/**
 * What the mocked sync Worker was sent by a page
 * @param page - Page
 * @returns Its requests
 */
export function syncRequests(page: Page): SyncRequests {
    return requests.get(page) ?? { saved: [], removed: [], grouped: [], stacked: [] };
}

/**
 * Pair the browser with a trusted account of a mocked sync Worker that takes every map art change
 * @param page - Page
 */
export async function pairWithTrustedAccount(page: Page): Promise<void> {
    await mockConfigRoute(page, { historyUrl: HISTORY_URL, syncUrl: SYNC_URL });
    await page.addInitScript(() => { localStorage.setItem('shop-trades-sync-device', JSON.stringify({ token: 'trusted-token', deviceId: 'browser' })); });
    const seen: SyncRequests = { saved: [], removed: [], grouped: [], stacked: [] };
    requests.set(page, seen);
    await page.routeWebSocket(SYNC_SOCKET_ROUTE_PATTERN, (socket) => { void socket.close(); });
    await page.route(SYNC_ROUTE_PATTERN, async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname;
        if (request.method() === 'POST' && path === '/map-art/piece') { seen.saved.push(request.postDataJSON()); }
        if (request.method() === 'DELETE' && path.startsWith('/map-art/piece/')) { seen.removed.push(path.slice('/map-art/piece/'.length)); }
        if (request.method() === 'POST' && path === '/map-art/groups') { seen.grouped.push(request.postDataJSON() as SyncRequests['grouped'][number]); }
        if (request.method() === 'POST' && path === '/map-art/stacks') { seen.stacked.push(request.postDataJSON() as SyncRequests['stacked'][number]); }
        const known = request.method() === 'OPTIONS' || path.startsWith('/map-art/piece') || path.startsWith('/map-art/groups') || path === '/map-art/stacks';
        await route.fulfill({ status: known ? 204 : 503, headers: SYNC_CORS_HEADERS });
    });
}
