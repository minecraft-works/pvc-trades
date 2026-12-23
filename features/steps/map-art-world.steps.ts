/**
 * Step definitions for map art through the real Workers (ADR-049): the game
 * mod of a trusted account reports pictures and walls to the sync Worker, the
 * browser of a trusted account or another changes them, and the history
 * Worker serves what they stored (tests/helpers/map-art-server.ts)
 */
import { expect, type Page } from '@playwright/test';

import { SYNC_URL } from '../../tests/helpers/endpoints';
import { createMapArtAccount, type MapArtAccount, reportMapPicture, reportMapPiece, serveMapArtFrom } from '../../tests/helpers/map-art-server';
import type { SyncServerMock } from '../../tests/helpers/sync-server-mock';
import { mockConfigRoute } from '../../tests/helpers/test-config';
import { Given, Then, When } from './fixtures';
import { details, HISTORY_URL, nearCopy, plain, served, SUNSET, WATER_AND_FIRE } from './helpers/map-art';

/** What a scenario's game mod sent: its account, and its pictures by name */
interface Sent {
    readonly account: MapArtAccount;
    readonly pictures: Map<string, Buffer>;
}

const sentTo = new WeakMap<SyncServerMock, Sent>();

/** The wall the game mod reports, top-left frame */
const WALL = { x: 120, y: 70, z: 40, world: 'overworld' };

/**
 * What the scenario's game mod sent
 * @param server - The fake sync server
 * @returns Its account and pictures
 */
function sent(server: SyncServerMock): Sent {
    const known = sentTo.get(server);
    if (!known) { throw new Error('No game mod sent map art in this scenario'); }
    return known;
}

/**
 * A trusted player's game mod reports pictures seen in item frames, a few blocks apart
 * @param server - The fake sync server
 * @param pictures - Their names and colours
 */
async function trustedGameSends(server: SyncServerMock, pictures: readonly { readonly name: string; readonly picture: Buffer }[]): Promise<void> {
    const account = await createMapArtAccount(server, true);
    const known: Sent = { account, pictures: new Map() };
    sentTo.set(server, known);
    for (const [index, { name, picture }] of pictures.entries()) {
        await reportMapPicture(server, account.mod, { name, id: 100 + index, colors: picture, seen: { x: index * 3, y: 64, z: 10, world: 'overworld', kind: 'frame' } });
        known.pictures.set(name, picture);
    }
}

/**
 * Pair the browser with an account of the fake sync server, and have the history Worker serve what it stored
 * @param page - Page
 * @param server - The fake sync server
 * @param account - The account's browser credentials
 */
async function pairBrowser(page: Page, server: SyncServerMock, account: MapArtAccount): Promise<void> {
    await mockConfigRoute(page, { historyUrl: HISTORY_URL, syncUrl: SYNC_URL });
    await page.addInitScript((credentials) => { localStorage.setItem('shop-trades-sync-device', JSON.stringify(credentials)); }, account.web);
    await server.attach(page);
    await serveMapArtFrom(page, server);
}

Given('a trusted player\'s game mod sent three pictures of water and three of fire', async ({ syncServer }) => {
    await trustedGameSends(syncServer, WATER_AND_FIRE);
});

Given('a trusted player\'s game mod sent {string} and {string} from item frames', async ({ syncServer }, first: string, second: string) => {
    await trustedGameSends(syncServer, [{ name: first, picture: SUNSET }, { name: second, picture: plain(29 * 4 + 1) }]);
});

Given('a trusted player\'s game mod sent {string} and a near copy of it', async ({ syncServer }, name: string) => {
    await trustedGameSends(syncServer, [{ name, picture: SUNSET }, { name: `${name} (copy)`, picture: nearCopy(SUNSET, 40) }]);
});

Given('this browser is paired with the trusted player\'s account', async ({ page, syncServer }) => {
    await pairBrowser(page, syncServer, sent(syncServer).account);
});

Given('this browser is paired with an account that is not trusted', async ({ page, syncServer }) => {
    await pairBrowser(page, syncServer, await createMapArtAccount(syncServer, false));
});

When('the game mod reports {string} and {string} side by side on a wall', async ({ syncServer }, left: string, right: string) => {
    const { account, pictures } = sent(syncServer);
    const cell = (name: string): { hash: string; rotation: number } => {
        const picture = pictures.get(name);
        if (!picture) { throw new Error(`The game mod never sent ${name}`); }
        return { hash: served(picture).hash, rotation: 0 };
    };
    await reportMapPiece(syncServer, account.mod, { name: 'Wall', seen: WALL, width: 2, height: 1, cells: [cell(left), cell(right)] });
});

Then('{string} is also seen where the game mod saw the wall', async ({ page }, name: string) => {
    const viewer = await details(page, name);
    await expect(viewer.locator('.map-art-card-section').first().getByText(`${String(WALL.x)}, ${String(WALL.y)}, ${String(WALL.z)}`, { exact: true })).toBeVisible();
});
