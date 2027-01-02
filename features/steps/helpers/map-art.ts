/**
 * Shared helpers of the map art steps (ADR-049): the pictures, a history
 * Worker's map art index served from a description, and the photos, the
 * viewer and the trade rows of the page
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

import { expect, type Locator, type Page } from '@playwright/test';

import { computeMapSignature, encodeMapSignature } from '../../../src/map-art/map-art-signature';
import { type TwinPair, twinPairs, TWINS } from '../../../src/map-art/map-art-twins';
import { HISTORY_MAP_ART_ROUTE_PATTERN } from '../../../tests/helpers/endpoints';

export const HISTORY_URL = 'https://pvc-history.minecraft-works.workers.dev/';
export const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };
/** The Map Art page */
export const PAGE = '#map-art-page';
/** The viewer: a photo full screen */
export const VIEWER = '#map-art-dialog';
/** The arrange dialog */
export const ARRANGE = '#map-art-arrange-dialog';
/** The map art shop's place */
export const PLACE = { x: -56, y: 66, z: 55, world: 'overworld' };

/** The picture of docs/sync-protocol.md's example: a sun over the sea */
const EXAMPLE = JSON.parse(readFileSync(new URL('../../../docs/sync-protocol/examples/http-map-art.json', import.meta.url), 'utf8')) as { map: { colors: string } };
export const SUNSET = Buffer.from(EXAMPLE.map.colors, 'base64');

/** The sky of the example, its normal shade (light blue × 220 / 255) */
export const SKY = [88, 132, 186, 255];

/** Colour indices of water and fire, their normal shade (the base colour × 4 + 2) */
export const WATER = 4 * 12 + 2;
export const FIRE = 4 * 4 + 2;

/**
 * A picture as the history Worker serves it, and its hash
 * @param deflated - Raw deflate of the 16,384 indices
 * @returns Its hash and bytes
 */
export function served(deflated: Buffer): { readonly hash: string; readonly bytes: Buffer } {
    return { hash: createHash('sha256').update(inflateRawSync(deflated)).digest('hex'), bytes: deflated };
}

/**
 * A picture of one colour
 * @param index - Colour index of every pixel
 * @returns Raw deflate of its indices
 */
export function plain(index: number): Buffer {
    return deflateRawSync(new Uint8Array(16_384).fill(index));
}

/**
 * A picture of one colour with dots of its darker shade, like dithering
 * @param index - Colour index of most pixels
 * @returns Raw deflate of its indices
 */
export function dotted(index: number): Buffer {
    return deflateRawSync(Uint8Array.from({ length: 16_384 }, (_unused, pixel) => (pixel % 3 === 0 ? index - 1 : index)));
}

/**
 * A picture of one colour with lines of its darker shade
 * @param index - Colour index of most pixels
 * @returns Raw deflate of its indices
 */
export function stripes(index: number): Buffer {
    return deflateRawSync(Uint8Array.from({ length: 16_384 }, (_unused, pixel) => (Math.floor(pixel / 128) % 4 === 0 ? index - 1 : index)));
}

/** Three pictures of water and three of fire, mixed, newest first */
export const WATER_AND_FIRE: readonly { readonly name: string; readonly picture: Buffer }[] = [
    { picture: plain(WATER), name: 'Water 1' }, { picture: plain(FIRE), name: 'Fire 1' }, { picture: dotted(WATER), name: 'Water 2' },
    { picture: dotted(FIRE), name: 'Fire 2' }, { picture: stripes(WATER), name: 'Water 3' }, { picture: stripes(FIRE), name: 'Fire 3' },
];

/**
 * A near copy of a picture: its first pixels another colour, as a marker that moved
 * @param picture - Raw deflate of the picture's indices
 * @param pixels - How many pixels differ
 * @returns Raw deflate of the copy's indices
 */
export function nearCopy(picture: Buffer, pixels: number): Buffer {
    const indices = new Uint8Array(inflateRawSync(picture));
    indices.fill(FIRE, 0, pixels);
    return deflateRawSync(indices);
}

/** "Sunset" with two near copies of it (40 and 80 of its 16,384 pixels changed), newest first: the original is the oldest */
export const SUNSET_AND_COPIES: readonly { readonly name: string; readonly picture: Buffer }[] = [
    { picture: nearCopy(SUNSET, 80), name: 'Sunset again' }, { picture: nearCopy(SUNSET, 40), name: 'Sunset (copy)' }, { picture: SUNSET, name: 'Sunset' },
];

/**
 * Whether two maps may be near copies: they differ in few enough colour
 * indices (an index only shaded otherwise counts a quarter, so up to four
 * times the limit); stops counting as soon as they can't be
 * @param a - A map's indices
 * @param b - Another's
 * @returns False when they are surely not near copies
 */
function mayBeNear(a: Uint8Array, b: Uint8Array): boolean {
    let differing = 0;
    for (const [pixel, index] of a.entries()) {
        if (index !== b[pixel]) { differing++; }
        if (differing > TWINS.MAX_PIXELS * 4) { return false; }
    }
    return true;
}

/**
 * The near copies among pictures, as the hourly snapshot job finds them
 * @param pictures - Raw deflate of each, by hash
 * @returns The pairs up to 5 % apart, the lower hash first, and the pixels they differ in
 */
function nearCopies(pictures: ReadonlyMap<string, Buffer>): readonly TwinPair[] {
    const maps = [...pictures].map(([hash, bytes]) => ({ hash, indices: new Uint8Array(inflateRawSync(bytes)) }));
    return maps.flatMap((map, at) => twinPairs(map, maps.slice(at + 1).filter(other => mayBeNear(map.indices, other.indices))));
}

/** A block in a world */
export interface Place {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
}

/** A larger picture: maps side by side on a wall */
export interface MockPiece {
    readonly name: string;
    readonly seen?: Place;
    /** The item frames it hangs in */
    readonly places?: readonly Place[];
    readonly width: number;
    readonly height: number;
    readonly cells: readonly ({ readonly picture: Buffer; readonly rotation: number } | null)[];
}

/** A picture in the gallery: sent with or without a link */
export interface GalleryPicture {
    readonly picture: Buffer;
    readonly name: string;
    readonly seen?: Place;
    /** The item frames it hangs in, newest first */
    readonly places?: readonly Place[];
}

/** What a mocked history Worker serves besides the index */
export interface MapArtMockOptions {
    /** Pictures it answers 404 for, as if gone */
    readonly missing?: readonly Buffer[];
    /** The colour signatures fail (503) */
    readonly signaturesFail?: boolean;
}

/**
 * Serve a map art index and its pictures from the history Worker
 * @param page - Page
 * @param items - The shop's items with pictures; null for a bundle's missing slot
 * @param gallery - Every picture, newest first
 * @param pieces - Larger pictures
 * @param options - Pictures to leave out, signatures that fail
 */
export async function mockMapArt(page: Page, items: readonly { type: string; name: string; pictures: readonly (Buffer | null)[] }[], gallery: readonly GalleryPicture[] = [], pieces: readonly MockPiece[] = [], options: MapArtMockOptions = {}): Promise<void> {
    const pictures = new Map<string, Buffer>();
    const hashOf = (picture: Buffer): string => {
        const { hash, bytes } = served(picture);
        pictures.set(hash, bytes);
        return hash;
    };
    const index = {
        v: 1,
        shops: [{ ...PLACE, items: items.map(item => ({
            type: item.type,
            name: item.name,
            pictures: item.pictures.map(picture => (picture ? hashOf(picture) : null)),
        })) }],
        gallery: gallery.map(({ picture, name, seen, places = [] }, order) => {
            const at = Math.floor(Date.now() / 1000) - order * 86_400;
            return { hash: hashOf(picture), name, ...(seen && { seen }), places: places.map(place => ({ ...place, at })), at };
        }),
        pieces: pieces.map(({ name, seen, places = [], width, height, cells }, order) => ({
            key: order === 0 ? 'e'.repeat(64) : `${order.toString(16).padStart(2, '0')}${'e'.repeat(62)}`,
            name, ...(seen && { seen }), width, height, at: Math.floor(Date.now() / 1000) + 60 - order,
            places: places.map(place => ({ ...place, at: Math.floor(Date.now() / 1000) })),
            cells: cells.map(cell => (cell ? [hashOf(cell.picture), cell.rotation] : null)),
        })),
    };
    const gone = new Set((options.missing ?? []).map(picture => served(picture).hash));
    // Worked out before the page loads, so no answer waits for it
    const twins = nearCopies(pictures);
    await page.route(HISTORY_MAP_ART_ROUTE_PATTERN, async (route) => {
        const hash = new URL(route.request().url()).pathname.split('/', 3)[2];
        if (hash === undefined) {
            await route.fulfill({ headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify(index) });
            return;
        }
        if (hash === 'groups') {
            // None made by hand yet; a move shows on the page that made it at once
            await route.fulfill({ headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify({ v: 1, groups: {} }) });
            return;
        }
        if (hash === 'signatures') {
            if (options.signaturesFail) {
                await route.fulfill({ status: 503, headers: CORS_HEADERS });
                return;
            }
            // As the hourly snapshot job signs them (ADR-049 section 14), with the near copies among them (section 17)
            const signatures = Object.fromEntries([...pictures].map(([key, bytes]) => [key, encodeMapSignature(computeMapSignature(inflateRawSync(bytes)))]));
            await route.fulfill({ headers: CORS_HEADERS, contentType: 'application/json', body: JSON.stringify({ v: 1, signatures, twins }) });
            return;
        }
        const bytes = gone.has(hash) ? undefined : pictures.get(hash);
        await route.fulfill(bytes ? { headers: CORS_HEADERS, contentType: 'application/octet-stream', body: bytes } : { status: 404, headers: CORS_HEADERS });
    });
}

/**
 * A photo of the Map Art page, by its picture's name (a stack's front photo by its own name too)
 * @param page - Page
 * @param name - The picture's name
 * @returns Locator
 */
export function photo(page: Page, name: string): Locator {
    return page.locator(`${PAGE} .map-art-photo`).filter({ has: page.locator(`.map-art-photo-open:is([aria-label="${name}"], [aria-label^="${name}, "][aria-label$=" near copies"])`) });
}

/**
 * The names of the photos shown, in their order
 * @param page - Page
 * @returns Their pictures' names
 */
export function photoNames(page: Page): Promise<(string | null)[]> {
    return page.locator(`${PAGE} .map-art-photo-open`).evaluateAll(photos => photos.map(open => open.getAttribute('aria-label')));
}

/**
 * Close the viewer, if it shows
 * @param page - Page
 */
export async function closeViewer(page: Page): Promise<void> {
    if (await page.locator(VIEWER).isVisible()) {
        await page.keyboard.press('Escape');
        await expect(page.locator(VIEWER)).toBeHidden();
    }
}

/**
 * The viewer showing a picture: its photo is opened when the viewer shows another or none
 * @param page - Page
 * @param name - The picture's name
 * @returns The viewer
 */
export async function details(page: Page, name: string): Promise<Locator> {
    const viewer = page.locator(VIEWER);
    if (!(await viewer.isVisible()) || (await viewer.locator('.map-art-viewer-title').textContent()) !== name) {
        await closeViewer(page);
        await photo(page, name).locator('.map-art-photo-open').click();
    }
    await expect(viewer.locator('.map-art-viewer-title')).toHaveText(name);
    return viewer;
}

/**
 * The trade row of an item
 * @param page - Page
 * @param name - The item's name
 * @returns Locator
 */
export function row(page: Page, name: string): Locator {
    return page.locator('.trade-row').filter({ has: page.locator('.result-name', { hasText: name }) });
}

/**
 * Drag with the mouse in small steps, as a hand does
 * @param page - Page
 * @param from - What to pick up
 * @param to - Where to drop it
 */
export async function drag(page: Page, from: Locator, to: Locator): Promise<void> {
    const size = await from.boundingBox();
    if (!size) { throw new Error('Nothing to drag'); }
    // Pressed near its top, where it shows: the arrange bar at the window's foot may cover the rest
    await from.hover({ position: { x: size.width / 2, y: Math.min(size.height / 2, 24) } });
    const end = await to.boundingBox();
    if (!end) { throw new Error('Nowhere to drop it'); }
    await page.mouse.down();
    await page.mouse.move(end.x + (end.width / 2), end.y + (end.height / 2), { steps: 8 });
    await page.mouse.up();
}

/**
 * The group of photos a picture stands in, by the picture's name
 * @param page - Page
 * @param name - The picture's name
 * @returns Locator
 */
export function groupOf(page: Page, name: string): Locator {
    return page.locator(`${PAGE} .map-art-group`).filter({ has: page.locator(`.map-art-photo-open[aria-label="${name}"]`) });
}

/**
 * The names of a group's photos, A to Z
 * @param group - The group
 * @returns Their names
 */
export async function namesIn(group: Locator): Promise<string[]> {
    const names = await group.locator('.map-art-photo-open').evaluateAll(photos => photos.map(open => open.getAttribute('aria-label') ?? ''));
    return names.toSorted((a, b) => a.localeCompare(b));
}
