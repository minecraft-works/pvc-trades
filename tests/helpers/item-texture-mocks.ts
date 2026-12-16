/**
 * Item textures for the Collectables page (ADR-057) in tests: a texture index
 * of a few items, a stand-in for Mojang's client jar that answers Range
 * requests with a texture's local header and deflated PNG (and records each
 * range asked for) and its copy file by file (mcasset.cloud). No test reaches
 * the real hosts.
 * @module tests/helpers/item-texture-mocks
 */

import { deflateRawSync } from 'node:zlib';

import type { Page } from '@playwright/test';

import { ITEM_TEXTURE_ROUTE_PATTERN } from './endpoints.js';
import { createColoredPng } from './png-utilities.js';

/** The game's textures in the stand-in jar, and their colour */
const TEXTURES: readonly (readonly [path: string, rgb: readonly [number, number, number]])[] = [
    ['item/netherite_helmet', [70, 60, 60]],
    ['item/book', [150, 100, 60]],
    ['item/brown_dye', [110, 70, 40]],
    ['block/coal_ore', [90, 90, 90]],
    ['misc/enchanted_glint_item', [120, 60, 200]],
];

const JAR = 'https://piston-data.mojang.com/v1/objects/test/client.jar';
const MIRROR = 'https://assets.mcasset.cloud/26.2/assets/minecraft/textures/';
const CORS_HEADERS = { 'Access-Control-Allow-Origin': '*' };

/** How the page should find the texture hosts */
export interface TextureHosts {
    /** `range`: the jar answers Range requests; `whole`: it ignores them (200); `down`: it can't be reached */
    readonly jar: 'range' | 'whole' | 'down';
    /** Whether the copy file by file answers */
    readonly files: 'up' | 'down';
}

/**
 * A PNG of one colour
 * @param rgb - Its colour
 * @returns The PNG
 */
function solidPng(rgb: readonly [number, number, number]): Buffer {
    return createColoredPng(...rgb);
}

/**
 * The stand-in jar: each texture's local header and deflated PNG, one after another
 * @returns Its bytes and each texture's entry for the index
 */
function buildJar(): { readonly bytes: Buffer; readonly entries: readonly (readonly [string, number, number, number])[] } {
    const parts: Buffer[] = [];
    const entries: (readonly [string, number, number, number])[] = [];
    let offset = 0;
    for (const [path, rgb] of TEXTURES) {
        const name = Buffer.from(`assets/minecraft/textures/${path}.png`);
        const data = deflateRawSync(solidPng(rgb));
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04_03_4B_50, 0);
        local.writeUInt16LE(name.length, 26);
        entries.push([path, offset, data.length, 8]);
        parts.push(local, name, data);
        offset += local.length + name.length + data.length;
    }
    return { bytes: Buffer.concat(parts), entries };
}

/**
 * The texture index: the helmet, the book and the dye flat, coal ore a cube
 * @param entries - The jar's textures
 * @returns The index
 */
function textureIndex(entries: readonly (readonly [string, number, number, number])[]): unknown {
    return {
        v: 1,
        version: '26.2',
        jar: JAR,
        mirror: MIRROR,
        textures: entries,
        glint: 4,
        items: { netherite_helmet: { l: [0] }, book: { l: [1] }, brown_dye: { l: [2] }, coal_ore: { c: [3, 3, 3] } },
    };
}

/** The hosts as they normally answer */
const HOSTS_UP: TextureHosts = { jar: 'range', files: 'up' };

/**
 * Serve the texture index and its hosts
 * @param page - Page
 * @param hosts - How the hosts answer
 * @returns What the page asked for, filled as it asks: the jar's Range headers and the files' URLs, in order
 */
export async function mockItemTextures(page: Page, hosts: TextureHosts = HOSTS_UP): Promise<{ readonly ranges: string[]; readonly files: string[] }> {
    const jar = buildJar();
    const ranges: string[] = [];
    const files: string[] = [];
    await page.route('**/item-textures.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(textureIndex(jar.entries)) }));
    await page.route(ITEM_TEXTURE_ROUTE_PATTERN, async (route) => {
        const url = route.request().url();
        if (route.request().method() === 'OPTIONS') {
            return route.fulfill({ status: 204, headers: { ...CORS_HEADERS, 'Access-Control-Allow-Headers': 'range' } });
        }
        if (url === JAR) {
            const range = route.request().headers()['range'] ?? '';
            ranges.push(range);
            if (hosts.jar === 'down') { return route.abort(); }
            const bounds = /^bytes=(?<from>\d+)-(?<to>\d+)$/.exec(range)?.groups;
            if (hosts.jar === 'whole' || !bounds) { return route.fulfill({ status: 200, headers: CORS_HEADERS, body: jar.bytes }); }
            const from = Number(bounds['from']);
            const body = jar.bytes.subarray(from, Number(bounds['to']) + 1);
            return route.fulfill({ status: 206, headers: { ...CORS_HEADERS, 'Content-Range': `bytes ${String(from)}-${String(from + body.length - 1)}/${String(jar.bytes.length)}` }, body });
        }
        if (hosts.files === 'down') { return route.abort(); }
        files.push(url);
        return route.fulfill({ status: 200, headers: CORS_HEADERS, contentType: 'image/png', body: solidPng([110, 70, 40]) });
    });
    return { ranges, files };
}
