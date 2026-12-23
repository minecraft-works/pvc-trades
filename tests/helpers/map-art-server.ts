/**
 * Map art end to end for browser tests (ADR-049): the real sync Worker of the
 * scenario's fake sync server (sync-server-mock.ts) takes the game mod's
 * reports and a trusted browser's changes into its history database, the
 * snapshot job signs the pictures and finds their near copies, and the real history Worker serves that
 * database's index, pictures, signatures and groups to the page. Reloading
 * the page shows what the Workers stored, as the website does.
 * @module tests/helpers/map-art-server
 */

import type { Page } from '@playwright/test';

import { signMapPictures } from '../../scripts/history/map-signatures.js';
import { twinMapPictures } from '../../scripts/history/map-twins.js';
import { stubClient } from '../../scripts/history/stub-client.js';
import historyWorker from '../../workers/history/index.js';
import { HISTORY_MAP_ART_ROUTE_PATTERN } from './endpoints.js';
import type { SyncServerMock } from './sync-server-mock.js';

/** An account of the sync Worker: a browser and the game mod paired with it */
export interface MapArtAccount {
    readonly accountId: string;
    /** The browser's credentials, as it stores them */
    readonly web: { readonly token: string; readonly deviceId: string };
    /** The game mod's token */
    readonly mod: string;
}

/** A block in a world, and how the player saw a picture there */
export interface SeenPlace {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
    readonly kind?: 'frame' | 'inventory' | 'trade';
}

const JSON_HEADERS = { 'Content-Type': 'application/json' };

/**
 * POST a JSON body to the sync Worker as a device
 * @param server - The fake sync server
 * @param path - The path
 * @param token - The device's token, if any
 * @param body - The body
 * @returns The Worker's answer
 */
function post(server: SyncServerMock, path: string, token: string | undefined, body: unknown): Promise<Response> {
    const headers = token === undefined ? JSON_HEADERS : { ...JSON_HEADERS, Authorization: `Bearer ${token}` };
    return server.stub.fetch(path, { method: 'POST', headers, body: JSON.stringify(body) });
}

/**
 * The answer's body, failing on an unexpected status
 * @param response - The answer
 * @param expected - The statuses that are fine
 * @returns Its JSON body, or undefined for none
 */
async function expectStatus(response: Response, ...expected: readonly number[]): Promise<unknown> {
    const text = await response.text();
    if (!expected.includes(response.status)) { throw new Error(`The sync Worker answered ${String(response.status)}: ${text}`); }
    return text === '' ? undefined : JSON.parse(text);
}

/**
 * Create an account with a browser and a game mod, trusted to publish map art or not (`TRUSTED_SHOP_REPORTERS`)
 * @param server - The fake sync server
 * @param trusted - Whether the account is trusted
 * @returns Its id and the devices' credentials
 */
export async function createMapArtAccount(server: SyncServerMock, trusted: boolean): Promise<MapArtAccount> {
    const web = await expectStatus(await post(server, '/accounts', undefined, { name: 'Chrome on Windows', kind: 'web' }), 201) as { token: string; deviceId: string };
    const { code } = await expectStatus(await post(server, '/pairing', web.token, {}), 201) as { code: string };
    const game = await expectStatus(await post(server, '/pairing/claim', undefined, { code, kind: 'mod', name: 'PVC Trades mod' }), 201) as { token: string };
    const accountId = web.token.split('.', 1)[0] ?? '';
    if (trusted) {
        const { env } = server.stub;
        env.TRUSTED_SHOP_REPORTERS = [env.TRUSTED_SHOP_REPORTERS, accountId].filter(Boolean).join(',');
    }
    return { accountId, mod: game.token, web: { token: web.token, deviceId: web.deviceId } };
}

/**
 * The game mod reports a picture it saw (`POST /map-art`), then the hourly snapshot job signs it
 * @param server - The fake sync server
 * @param gameToken - The game mod's token
 * @param picture - Its name, the map id, raw deflate of its colours and where it was seen
 * @param picture.name - The map's name
 * @param picture.id - The map id in the game
 * @param picture.colors - Raw deflate of the 16,384 colour indices
 * @param picture.seen - Where the player saw it
 */
export async function reportMapPicture(server: SyncServerMock, gameToken: string, picture: { readonly name: string; readonly id: number; readonly colors: Buffer; readonly seen: SeenPlace }): Promise<void> {
    const { name, id, colors, seen } = picture;
    await expectStatus(await post(server, '/map-art', gameToken, { name, seen, map: { id, colors: colors.toString('base64') } }), 202, 204);
    await signMapPictures(stubClient(server.stub.historyDatabase));
    await twinMapPictures(stubClient(server.stub.historyDatabase));
}

/**
 * The game mod reports a wall of maps it saw (`POST /map-art/piece`); its maps were reported before
 * @param server - The fake sync server
 * @param gameToken - The game mod's token
 * @param piece - Its name, place, size and cells
 */
export async function reportMapPiece(server: SyncServerMock, gameToken: string, piece: unknown): Promise<void> {
    await expectStatus(await post(server, '/map-art/piece', gameToken, piece), 202, 204);
}

/**
 * Serve the history Worker's map art from the fake sync server's history database
 * @param page - Page
 * @param server - The fake sync server
 */
export async function serveMapArtFrom(page: Page, server: SyncServerMock): Promise<void> {
    const bindings = { DB: server.stub.historyDatabase, ALLOWED_ORIGINS: '' };
    await page.route(HISTORY_MAP_ART_ROUTE_PATTERN, async (route) => {
        const { pathname } = new URL(route.request().url());
        const response = await historyWorker.fetch(new Request(`https://pvc-history.test${pathname}`), bindings);
        // Without the Worker's caching headers: the page asks again after a reload, as the edge would answer
        await route.fulfill({
            status: response.status,
            headers: { 'Access-Control-Allow-Origin': '*', 'Content-Type': response.headers.get('Content-Type') ?? 'application/json' },
            body: Buffer.from(await response.arrayBuffer()),
        });
    });
}
