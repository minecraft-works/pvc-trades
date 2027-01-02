/**
 * Tile and shop data mocks for BDD navigation scenarios: colored tiles per
 * world, missing tiles and shops in both worlds.
 * @module tests/helpers/tile-map-mocks
 */

import type { Page, Route } from '@playwright/test';

import { mockShopData } from './app.js';
import { MULTI_WORLD_SHOPS } from './data-refresh-mocks.js';
import { BLUE_PIXEL_PNG, RED_PIXEL_PNG } from './png-utilities.js';
import { TILE_ROUTE_PATTERN } from './test-config.js';
import { tileWorldLabel } from './tile-url.js';

/**
 * Answer a tile request the way the map server does for tiles it has not
 * rendered: HTTP 200 with an empty body, which the browser cannot decode.
 * @param route
 */
export async function fulfillMissingTile(route: Route): Promise<void> {
    await route.fulfill({ status: 200, contentType: 'image/png', body: '' });
}

/**
 * Sets up colored tile mocks based on world in URL
 * - Overworld tiles: Blue
 * - Nether tiles: Red
 *
 * Mocks the map server for every tile, so no availability list is needed.
 * @param page
 */
export async function setupColoredTileMocks(page: Page): Promise<void> {
    await page.route(TILE_ROUTE_PATTERN, async (route: Route) => {
        const isNether = tileWorldLabel(route.request().url()) === 'nether';

        await route.fulfill({
            status: 200,
            contentType: 'image/png',
            body: isNether ? RED_PIXEL_PNG : BLUE_PIXEL_PNG
        });
    });
}

/**
 * Mock data with shops in both overworld and nether
 * Includes multiple shops for testing route display, timeline, and coordinate display
 */
export const MULTI_WORLD_SHOP_DATA = {
    data: [
        ...MULTI_WORLD_SHOPS,
        {
            shopName: 'Enchanted Items Shop',
            shopOwner: 'EnchantOwner',
            location: '50.0, 64.0, 50.0',
            world: 'World',
            recipes: [
                {
                    resultItem: { 
                        type: 'DIAMOND_SWORD', 
                        name: 'Diamond Sword', 
                        amount: 1,
                        enchant: { sharpness: 5, unbreaking: 3 }
                    },
                    item1: { type: 'DIAMOND', name: 'Diamond', amount: 10 },
                    stock: 5
                },
                {
                    resultItem: { 
                        type: 'SHULKER_BOX', 
                        name: '', 
                        amount: 1,
                        lore: ['- 64x DIAMOND', '- 64x DIAMOND', '- 64x EMERALD']
                    },
                    item1: { 
                        type: 'DIAMOND', 
                        name: 'Diamond', 
                        amount: 5,
                        enchant: { fortune: 3 }
                    },
                    item2: { type: 'EMERALD', name: 'Emerald', amount: 2 },
                    stock: 3
                }
            ]
        }
    ]
};

/**
 * Serve the test config and the multi-world shops as the shop data
 * @param page
 */
export async function setupMultiWorldDataMock(page: Page): Promise<void> {
    await mockShopData(page, MULTI_WORLD_SHOP_DATA);
}
