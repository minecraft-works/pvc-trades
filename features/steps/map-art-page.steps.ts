/**
 * Step definitions for the Map Art page (ADR-049 section 10): its photos, how
 * they are sorted, filtered and sized, and what a photo opened large says
 */
import { expect, type Locator, type Page } from '@playwright/test';

import { openApp } from '../../tests/helpers/app';
import { setupColoredTileMocks } from '../../tests/helpers/tile-map-mocks';
import { Given, Then, When } from './fixtures';
import { closeViewer, details, dotted, FIRE, mockMapArt, PAGE, photo, photoNames, plain, SKY, SUNSET, VIEWER, WATER } from './helpers/map-art';

/**
 * The places the viewer shows for a picture: the coordinates of its "Seen at" rows that are visible
 * @param page - Page
 * @param name - The picture's name
 * @returns Locator
 */
async function placeRows(page: Page, name: string): Promise<Locator> {
    const viewer = await details(page, name);
    return viewer.locator('.map-art-card-section').first().locator('li .map-art-row-text').filter({ visible: true });
}

Given('players sent {string} from a shop and {string} on its own, seen in two item frames', async ({ page }, linked: string, alone: string) => {
    const frame = { x: 812, y: 70, z: -1204, world: 'overworld' };
    await mockMapArt(page, [{ type: 'FILLED_MAP', name: linked, pictures: [SUNSET] }], [
        { picture: plain(29 * 4 + 1), name: alone, seen: frame, places: [frame, { x: 13, y: 79, z: -96, world: 'the_nether' }] },
        { picture: SUNSET, name: linked },
    ]);
});

Given('players saw {string} twice side by side on a wall, the right one upside down, and {string} on its own', async ({ page }, linked: string, alone: string) => {
    await mockMapArt(page, [], [
        { picture: plain(29 * 4 + 1), name: alone },
        { picture: SUNSET, name: linked },
    ], [{ name: 'Wall', width: 2, height: 1, cells: [{ picture: SUNSET, rotation: 0 }, { picture: SUNSET, rotation: 2 }] }]);
});

Given('players saw {string} twice side by side on a wall, the right one upside down, and {string} on its own, without colours', async ({ page }, linked: string, alone: string) => {
    await mockMapArt(page, [], [
        { picture: plain(29 * 4 + 1), name: alone },
        { picture: SUNSET, name: linked },
    ], [{ name: 'Wall', width: 2, height: 1, cells: [{ picture: SUNSET, rotation: 0 }, { picture: SUNSET, rotation: 2 }] }], { signaturesFail: true });
});

Given('players sent {string}, {string}, {string} and {string}, newest first, in two colours', async ({ page }, first: string, second: string, third: string, fourth: string) => {
    const names = [first, second, third, fourth];
    // Water, fire, then water and fire with darker dots: like colours not next to each other
    const pictures = [plain(WATER), plain(FIRE), dotted(WATER), dotted(FIRE)];
    await mockMapArt(page, [], names.map((name, at) => ({ picture: pictures[at] ?? plain(WATER), name })));
});

Given('players saw {string}, two maps tall with the shop\'s {string} on top, hanging in two item frames', async ({ page }, tall: string, sold: string) => {
    const frames = [{ x: 812, y: 70, z: -1204, world: 'overworld' }, { x: 13, y: 79, z: -96, world: 'the_nether' }];
    await mockMapArt(page, [{ type: 'FILLED_MAP', name: sold, pictures: [SUNSET] }], [{ picture: SUNSET, name: sold }], [
        { name: tall, places: frames, width: 1, height: 2, cells: [{ picture: SUNSET, rotation: 0 }, { picture: plain(WATER), rotation: 0 }] },
    ]);
});

Given('the app is open at the Map Art page', async ({ page }) => {
    await openApp(page, '#map-art');
    // The page opens once the history updates have loaded
    await expect(page.locator(PAGE)).toBeVisible();
});

When('I open the Map Art page', async ({ page }) => {
    await page.locator('#view-tab-map-art:enabled').click();
    await expect(page.locator(PAGE)).toBeVisible();
    await expect(page).toHaveURL(/#map-art$/u);
});

When('I show only the map art for sale', async ({ page }) => {
    await closeViewer(page);
    await page.locator(`${PAGE} .dialog-segment`, { hasText: 'In shops' }).click();
});

When('I show every map art picture', async ({ page }) => {
    await page.locator(`${PAGE} .dialog-segment`, { hasText: /^All/u }).click();
});

Then('the page lists {string} then {string}', async ({ page }, first: string, second: string) => {
    await expect.poll(() => photoNames(page)).toEqual([first, second]);
    // The chosen filter counts what it shows
    await expect(page.locator(`${PAGE} .dialog-segment[aria-checked="true"] .dialog-segment-count`)).toHaveText('2');
});

Then('the page lists {string}, {string}, {string} and {string}', async ({ page }, first: string, second: string, third: string, fourth: string) => {
    await expect.poll(() => photoNames(page)).toEqual([first, second, third, fourth]);
});

Then('the page lists only {string}', async ({ page }, name: string) => {
    await expect.poll(() => photoNames(page)).toEqual([name]);
});

Then('{string} is seen at {string} and {string}', async ({ page }, name: string, first: string, second: string) => {
    const rows = await placeRows(page, name);
    await expect(rows).toHaveText([first, second]);
});

Then('{string} is for sale at {string}', async ({ page }, name: string, shop: string) => {
    const viewer = await details(page, name);
    const sale = viewer.locator('.map-art-sale');
    await expect(sale.locator('.map-art-sale-line')).toHaveText('2× Diamond → 1× Filled map “Sunset”');
    await expect(sale.locator('.map-art-shop')).toHaveText(shop);
});

Then('the page draws its pictures', async ({ page }) => {
    await closeViewer(page);
    // Drawn as they scroll into view: the top left of each is opaque once its picture is in
    const alphas = (): Promise<(number | undefined)[]> => page.locator(`${PAGE} canvas.map-art-thumb`)
        .evaluateAll(canvases => canvases.map(canvas => (canvas as HTMLCanvasElement).getContext('2d')?.getImageData(0, 0, 1, 1).data[3]));
    await expect.poll(alphas).toEqual([255, 255]);
});

When('I show the trades of {string} from its photo', async ({ page }, name: string) => {
    await closeViewer(page);
    // The photo's faint tag: its trades in the Trades view
    await photo(page, name).getByRole('button', { name: `1 trade of ${name}` }).click();
});

Then('the trades show again', async ({ page }) => {
    await expect(page.locator(PAGE)).toBeHidden();
    await expect(page).not.toHaveURL(/#/u);
    await expect(page.locator('#table-container')).toBeVisible();
    await expect(page.locator('#view-tab-trades')).toHaveAttribute('aria-selected', 'true');
});

When('I show where {string} hangs in the Nether on the map', async ({ page }, name: string) => {
    await setupColoredTileMocks(page);
    const viewer = await details(page, name);
    await viewer.getByRole('button', { name: /in the Nether/u }).click();
});

Then('the photo {string} has a pin counting {int} places', async ({ page }, name: string, count: number) => {
    const pin = photo(page, name).locator('.map-art-photo-places');
    await expect(pin).toHaveText(String(count));
    await expect(pin).toHaveAccessibleName(`Where ${name} hangs: ${String(count)} places`);
});

Then('the tag of the photo {string} stands above its pin, both whole inside it', async ({ page }, name: string) => {
    const boxes = await photo(page, name).evaluate(element => [element, element.querySelector('.map-art-photo-places'), element.querySelector('.map-art-photo-trades')]
        .map((node) => {
            if (!node) { return; }
            const { top, bottom, left, right } = node.getBoundingClientRect();
            return { top, bottom, left, right };
        }));
    const [frame, pin, tag] = boxes;
    if (!frame || !pin || !tag) { throw new Error(`The photo ${name} has no pin or no tag`); }
    expect(tag.bottom).toBeLessThanOrEqual(pin.top);
    for (const badge of [pin, tag]) {
        expect(badge.left).toBeGreaterThanOrEqual(frame.left);
        expect(badge.right).toBeLessThanOrEqual(frame.right);
        expect(badge.top).toBeGreaterThanOrEqual(frame.top);
        expect(badge.bottom).toBeLessThanOrEqual(frame.bottom);
    }
});

Then('the photo {string} has no pin', async ({ page }, name: string) => {
    await expect(photo(page, name)).toBeVisible();
    await expect(photo(page, name).locator('.map-art-photo-places')).toHaveCount(0);
});

Given('players saw {string} near spawn, and earlier at the world border', async ({ page }, name: string) => {
    await mockMapArt(page, [], [{ picture: plain(29 * 4 + 1), name, places: [{ x: -597, y: 70, z: -3696, world: 'overworld' }, { x: -35_991, y: 70, z: 88, world: 'overworld' }] }]);
});

Then('the map shows the newest place close up, not the whole world', async ({ page }) => {
    await expect(page.locator('#map-container .placed-marker').first()).toBeVisible();
    const view = await page.evaluate(() => {
        const map = (globalThis as unknown as { __leafletMap: { getZoom: () => number; getMinZoom: () => number } }).__leafletMap;
        return { zoom: map.getZoom(), min: map.getMinZoom() };
    });
    expect(view.zoom).toBeGreaterThan(view.min + 3);
    // The newest place is in the middle of the map
    const map = await page.locator('#map-container').boundingBox();
    const places = await page.locator('#map-container .placed-marker').evaluateAll(markers => markers.map(marker => marker.getBoundingClientRect()));
    const middle = { x: (map?.x ?? 0) + (map?.width ?? 0) / 2, y: (map?.y ?? 0) + (map?.height ?? 0) / 2 };
    expect(places.some(box => Math.hypot(box.x + box.width / 2 - middle.x, box.y + box.height / 2 - middle.y) < 4)).toBe(true);
});

When('I press the pin of the photo {string}', async ({ page }, name: string) => {
    await setupColoredTileMocks(page);
    await photo(page, name).locator('.map-art-photo-places').click();
});

Then('the focus is on the pin of the photo {string}', async ({ page }, name: string) => {
    await expect(photo(page, name).locator('.map-art-photo-places')).toBeFocused();
});

Then('the viewer is closed', async ({ page }) => {
    await expect(page.locator(VIEWER)).toBeHidden();
});

When('I show all the places of {string} on the map', async ({ page }, name: string) => {
    await setupColoredTileMocks(page);
    const viewer = await details(page, name);
    await viewer.getByRole('button', { name: /^Show all \d+ on the map$/u }).click();
});

Then('the map shows {string} in the Nether', async ({ page }, name: string) => {
    await expect(page.locator('#map-dialog')).toBeVisible();
    await expect(page.locator('#map-container .map-shop-tooltip--selected')).toContainText(name);
    await expect(page.locator('#map-coords')).toContainText('13, 79, -96');
});

Then('the page shows the wall as one picture of {int} × {int} maps', async ({ page }, width: number, height: number) => {
    const wall = photo(page, 'Wall');
    await expect(wall.locator('canvas')).toHaveAttribute('width', String(width * 128));
    await expect(wall.locator('canvas')).toHaveAttribute('height', String(height * 128));
    // A photo as wide as its picture's shape
    const box = await wall.boundingBox();
    expect(Math.round((box?.width ?? 0) / (box?.height ?? 1))).toBe(width / height);
    const viewer = await details(page, 'Wall');
    await expect(viewer.locator('.map-art-card-meta')).toHaveText(new RegExp(`^${String(width)} × ${String(height)} maps · `, 'u'));
    await closeViewer(page);
});

Then('the right map is drawn upside down', async ({ page }) => {
    const pixel = (x: number): Promise<number[]> => photo(page, 'Wall').locator('canvas')
        .evaluate((canvas: HTMLCanvasElement, at: number) => [...(canvas.getContext('2d')?.getImageData(at, 0, 1, 1).data ?? [])], x);
    // The left map's top is sky; the right one, turned half round, shows its sea at the top
    await expect.poll(() => pixel(0)).toEqual(SKY);
    await expect.poll(() => pixel(128)).toEqual([55, 55, 220, 255]);
});
Given('players saw {string} in {int} item frames', async ({ page }, name: string, count: number) => {
    const places = Array.from({ length: count }, (_unused, index) => ({ x: (index + 1) * 100, y: 64, z: 0, world: 'overworld' }));
    await mockMapArt(page, [], [{ picture: plain(29 * 4 + 1), name, places }]);
});

Then('{string} shows {int} places and {string}', async ({ page }, name: string, count: number, more: string) => {
    const rows = await placeRows(page, name);
    await expect(rows).toHaveCount(count);
    const viewer = await details(page, name);
    await expect(viewer.getByRole('button', { name: more })).toHaveAttribute('aria-expanded', 'false');
});

When('I show more places of {string}', async ({ page }, name: string) => {
    const viewer = await details(page, name);
    await viewer.getByRole('button', { name: /^Show \d+ more$/u }).click();
});

Then('{string} shows all {int} places, newest first', async ({ page }, name: string, count: number) => {
    const rows = await placeRows(page, name);
    await expect(rows).toHaveText(Array.from({ length: count }, (_unused, index) => `${String((index + 1) * 100)}, 64, 0`));
    const viewer = await details(page, name);
    await expect(viewer.getByRole('button', { name: 'Show fewer' })).toHaveAttribute('aria-expanded', 'true');
});

When('I choose small photos', async ({ page }) => {
    await page.locator(`${PAGE} [aria-label="Photo size"] .dialog-segment`, { hasText: 'S' }).click();
});

When('I sort the map art by {string}', async ({ page }, label: string) => {
    await page.locator(`${PAGE} [aria-label="Sort by"] .dialog-segment`, { hasText: label }).click();
});

When('I step through the map art sort with the keyboard twice', async ({ page }) => {
    await page.locator(`${PAGE} [aria-label="Sort by"] [aria-checked="true"]`).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
});

When('I tap the {string} map art sort', async ({ page }, label: string) => {
    await page.locator(`${PAGE} [aria-label="Sort by"] .dialog-segment`, { hasText: label }).tap();
});

Then('the photos are small and show no text', async ({ page }) => {
    await expect(page.locator(`${PAGE} .map-art-page-body`)).toHaveAttribute('data-size', 'small');
    await expect(page.locator(`${PAGE} [aria-label="Photo size"] [aria-checked="true"]`)).toHaveText('S');
    await expect(page.locator(`${PAGE} .map-art-photo`)).toHaveCount(2);
    const heights = await page.locator(`${PAGE} .map-art-photo`).evaluateAll(photos => photos.map(each => each.getBoundingClientRect().height));
    expect(Math.max(...heights)).toBeLessThan(150);
    // Small photos keep the seen pin button visible while hiding its count text
    await expect(page.locator(`${PAGE} .map-art-photo-places`).first()).toBeVisible();
    await expect(page.locator(`${PAGE} .map-art-photos`)).toHaveText('', { useInnerText: true });
});

/** Where the photos were before one opened, and how to measure them again */
const photosBefore = new WeakMap<Page, { readonly before: string; readonly boxes: () => Promise<string> }>();

When('I open the photo {string}', async ({ page }, name: string) => {
    const boxes = (): Promise<string> => page.locator(`${PAGE} .map-art-photo`).evaluateAll(photos => JSON.stringify(photos.map((each) => {
        const { x, y, width, height } = each.getBoundingClientRect();
        return [x, y, width, height];
    })));
    const before = await boxes();
    await photo(page, name).locator('.map-art-photo-open').click();
    await expect(page.locator(VIEWER)).toBeVisible();
    photosBefore.set(page, { before, boxes });
});

Then('the viewer shows {string} large, seen at {string} and {string}', async ({ page }, name: string, first: string, second: string) => {
    const viewer = page.locator(VIEWER);
    await expect(viewer.locator('.map-art-viewer-title')).toHaveText(name);
    await expect(viewer.locator('.map-art-card-section').first().locator('li .map-art-row-text')).toHaveText([first, second]);
    // Drawn once its picture is in, and far larger than its photo
    const canvas = viewer.locator('canvas.map-art-viewer-picture');
    await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) => element.getContext('2d')?.getImageData(4, 4, 1, 1).data[3])).toBe(255);
    const box = await canvas.boundingBox();
    expect(box?.height).toBeGreaterThan(400);
});

Then('the photos stayed where they were', async ({ page }) => {
    const measured = photosBefore.get(page);
    expect(measured).toBeDefined();
    expect(await measured?.boxes()).toBe(measured?.before);
});

When('I go to the next photo', async ({ page }) => {
    await page.keyboard.press('ArrowRight');
});

Then('the viewer shows {string}', async ({ page }, name: string) => {
    // Open: a closed viewer keeps what it showed last
    await expect(page.locator(VIEWER)).toBeVisible();
    await expect(page.locator(`${VIEWER} .map-art-viewer-title`)).toHaveText(name);
});

When('I close the viewer', async ({ page }) => {
    await page.keyboard.press('Escape');
    await expect(page.locator(VIEWER)).toBeHidden();
    await expect(page.locator(PAGE)).toBeVisible();
});

When('I open the Map Art page again', async ({ page }) => {
    await page.reload();
    await expect(page.locator(`${PAGE} .map-art-photo`).first()).toBeVisible();
});

When('I try to open the Map Art page', async ({ page }) => {
    await page.locator('#view-tab-map-art:enabled').click();
});

Then('the trades still show', async ({ page }) => {
    await expect(page.locator(PAGE)).toBeHidden();
    await expect(page.locator('.trade-row').first()).toBeVisible();
    await expect(page.locator('#view-tab-trades')).toHaveAttribute('aria-selected', 'true');
    await expect(page).not.toHaveURL(/#map-art/u);
});

Then('the Map Art page says {string}', async ({ page }, text: string) => {
    await expect(page.locator(`${PAGE} .map-art-empty`)).toHaveText(text);
});
