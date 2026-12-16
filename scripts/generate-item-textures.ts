/**
 * Write `public/item-textures.json` (ADR-057): where each item texture lies
 * in the game's jar on Mojang's server and how each item type is drawn. The
 * page then fetches just the bytes of a texture it shows. Run it when the
 * server moves to another Minecraft version:
 *
 *   npx tsx scripts/generate-item-textures.ts [version]
 *
 * The jar is downloaded once per version into node_modules/.cache.
 *
 * @module scripts/generate-item-textures
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';

import * as v from 'valibot';

import { findCentralDirectory, type JarEntry, readCentralDirectory } from '../src/collectables/jar-entry.js';
import { resolveItem } from './item-textures/item-models.js';

const DEFAULT_VERSION = '26.2';
const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const OUTPUT = 'public/item-textures.json';
const CACHE = path.join('node_modules', '.cache', 'item-textures');
const GLINT = 'misc/enchanted_glint_item';

const ManifestSchema = v.object({ versions: v.array(v.object({ id: v.string(), url: v.string() })) });
const VersionSchema = v.object({ downloads: v.object({ client: v.object({ url: v.string(), sha1: v.string() }) }) });

/**
 * Fetch JSON and check it
 * @param url - Where
 * @param schema - What it must be
 * @returns It
 */
async function fetchJson<T extends v.GenericSchema>(url: string, schema: T): Promise<v.InferOutput<T>> {
    const response = await fetch(url);
    if (!response.ok) { throw new Error(`${url}: HTTP ${response.status}`); }
    const parsed = v.safeParse(schema, await response.json());
    if (!parsed.success) { throw new Error(`${url}: unexpected answer`); }
    return parsed.output;
}

/**
 * The client jar of a version: from the cache, else downloaded
 * @param version - The Minecraft version
 * @returns Its URL on Mojang's server and its bytes
 */
async function clientJar(version: string): Promise<{ readonly url: string; readonly bytes: Uint8Array }> {
    const manifest = await fetchJson(MANIFEST, ManifestSchema);
    const entry = manifest.versions.find(candidate => candidate.id === version);
    if (!entry) { throw new Error(`Minecraft ${version} is not in Mojang's version manifest`); }
    const details = await fetchJson(entry.url, VersionSchema);
    const { url, sha1 } = details.downloads.client;
    const cached = path.join(CACHE, `${sha1}.jar`);
    if (!existsSync(cached)) {
        console.log(`Downloading the ${version} client jar…`);
        const response = await fetch(url);
        if (!response.ok) { throw new Error(`${url}: HTTP ${response.status}`); }
        mkdirSync(CACHE, { recursive: true });
        writeFileSync(cached, new Uint8Array(await response.arrayBuffer()));
    }
    return { url, bytes: new Uint8Array(readFileSync(cached)) };
}

/**
 * A file of the jar, inflated
 * @param jar - The jar's bytes
 * @param entry - The file
 * @returns Its bytes
 */
function entryBytes(jar: Uint8Array, entry: JarEntry): Uint8Array {
    const view = new DataView(jar.buffer, jar.byteOffset + entry.offset);
    const start = entry.offset + 30 + view.getUint16(26, true) + view.getUint16(28, true);
    const data = jar.subarray(start, start + entry.compressedSize);
    return entry.method === 8 ? inflateRawSync(data) : data;
}

/**
 * The game's items and how each is drawn
 * @param jar - The jar's bytes
 * @returns The textures (path, offset, size, method), the glint's number and each item's model
 */
function vanillaItems(jar: Uint8Array): { textures: [string, number, number, number][]; glint: number | undefined; items: Record<string, { l: number[] } | { c: number[] }> } {
    const place = findCentralDirectory(jar.subarray(Math.max(0, jar.length - 65_558)));
    if (!place) { throw new Error('The jar has no central directory'); }
    const entries = new Map(readCentralDirectory(jar.subarray(place.offset, place.offset + place.size)).map(entry => [entry.name, entry]));
    const read = (path: string): unknown => {
        const entry = entries.get(`assets/minecraft/${path}`);
        if (!entry) { return undefined; }
        try { return JSON.parse(new TextDecoder().decode(entryBytes(jar, entry))) as unknown; } catch { return undefined; }
    };
    const textures: [string, number, number, number][] = [];
    const numbers = new Map<string, number>();
    const textureNumber = (path: string): number | undefined => {
        const known = numbers.get(path);
        if (known !== undefined) { return known; }
        const entry = entries.get(`assets/minecraft/textures/${path}.png`);
        if (!entry) { return undefined; }
        numbers.set(path, textures.length);
        textures.push([path, entry.offset, entry.compressedSize, entry.method]);
        return textures.length - 1;
    };
    const items: Record<string, { l: number[] } | { c: number[] }> = {};
    const ids = [...entries.keys()].map(name => /^assets\/minecraft\/items\/(?<id>[a-z\d_]+)\.json$/.exec(name)?.groups?.['id']).filter(id => id !== undefined).toSorted((a, b) => a.localeCompare(b));
    for (const id of ids) {
        const model = resolveItem(id, read);
        const paths = model && ('layers' in model ? model.layers : model.cube);
        const references = (paths ?? []).map(path => textureNumber(path));
        const known = references.filter(reference => reference !== undefined);
        if (model && known.length > 0 && known.length === references.length) {
            items[id] = 'layers' in model ? { l: known } : { c: known };
        }
    }
    return { items, textures, glint: textureNumber(GLINT) };
}

const [version = DEFAULT_VERSION] = process.argv.slice(2);
const jar = await clientJar(version);
const vanilla = vanillaItems(jar.bytes);
const index = { v: 1, version, jar: jar.url, mirror: `https://assets.mcasset.cloud/${version}/assets/minecraft/textures/`, ...vanilla };
writeFileSync(OUTPUT, `${JSON.stringify(index)}\n`);
console.log(`${OUTPUT}: Minecraft ${version}, ${Object.keys(vanilla.items).length} items, ${vanilla.textures.length} textures`);
