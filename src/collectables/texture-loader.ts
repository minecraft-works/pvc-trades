/**
 * Fetches the item textures the Collectables page draws (ADR-057): a game
 * texture is a few hundred bytes of the client jar on Mojang's server, asked
 * for with a Range request and inflated in the browser
 * (`DecompressionStream`); when that fails (a browser that asks first, a
 * server that sends the whole jar) its copy file by file on mcasset.cloud.
 * Each becomes a `data:` URL, kept for the visit and in Cache Storage across visits, at most
 * six requests at a time. Lazy, with the page.
 *
 * @module collectables/texture-loader
 */

import { LOCAL_HEADER_SIZE, localDataStart } from './jar-entry.js';
import type { TextureSource } from './texture-index.js';

/** Requests at once: what a browser opens per host anyway */
const CONCURRENCY = 6;

/** Room for a local header's extra field, which the central directory doesn't give */
const EXTRA_ROOM = 128;

/** Where textures are kept across visits; a new version is a new jar, so a new key */
const CACHE_NAME = 'pvc-item-textures-v2';

/**
 * A texture's key: a URL of its own (Cache Storage ignores a `#fragment`, so the jar's textures each get a query)
 * @param jar - The jar's URL
 * @param source - The texture
 * @returns Its key
 */
function textureKey(jar: string, source: TextureSource): string {
    return `${jar}?texture=${encodeURIComponent(source.path)}`;
}

/** Textures by key: the visit's copy */
const loaded = new Map<string, Promise<string | undefined>>();

/** Requests waiting for a free slot */
const waiting: (() => void)[] = [];
let running = 0;

/**
 * Run a request when a slot is free
 * @param request - The request
 * @returns Its result
 */
async function queued<T>(request: () => Promise<T>): Promise<T> {
    if (running >= CONCURRENCY) { await new Promise<void>((resolve) => { waiting.push(resolve); }); }
    running++;
    try {
        return await request();
    } finally {
        running--;
        waiting.shift()?.();
    }
}

/**
 * Bytes as a `data:` URL of a PNG
 * @param bytes - The PNG
 * @returns The URL
 */
function pngUrl(bytes: Uint8Array): string {
    let binary = '';
    for (const byte of bytes) { binary += String.fromCodePoint(byte); }
    return `data:image/png;base64,${btoa(binary)}`;
}

/**
 * Inflate deflated bytes
 * @param data - Raw deflate data
 * @returns The bytes
 */
async function inflate(data: Uint8Array): Promise<Uint8Array> {
    const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Read a texture out of the jar with one Range request
 * @param jar - The jar's URL
 * @param source - The texture: its path, where its local header starts, its size and method
 * @returns Its PNG bytes, or undefined when the server didn't send just that range
 */
async function fromJar(jar: string, source: TextureSource): Promise<Uint8Array | undefined> {
    const nameLength = `assets/minecraft/textures/${source.path}.png`.length;
    const end = source.offset + LOCAL_HEADER_SIZE + nameLength + EXTRA_ROOM + source.size - 1;
    const abort = new AbortController();
    const response = await fetch(jar, { headers: { Range: `bytes=${String(source.offset)}-${String(end)}` }, signal: abort.signal });
    if (response.status !== 206) {
        // Never read a whole 40 MB jar for one texture
        abort.abort();
        return undefined;
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const start = localDataStart(bytes);
    if (start === undefined || start + source.size > bytes.byteLength) { return undefined; }
    const data = bytes.subarray(start, start + source.size);
    return source.method === 8 ? inflate(data) : data;
}

/**
 * A file's bytes
 * @param url - Where
 * @returns Them, or undefined on an error answer
 */
async function fromFile(url: string): Promise<Uint8Array | undefined> {
    const response = await fetch(url);
    return response.ok ? new Uint8Array(await response.arrayBuffer()) : undefined;
}

/**
 * A texture's bytes from wherever it can be had
 * @param jar - The jar's URL
 * @param source - The texture
 * @returns Its PNG bytes, or undefined
 */
async function fetchTexture(jar: string, source: TextureSource): Promise<Uint8Array | undefined> {
    try {
        const bytes = await fromJar(jar, source);
        if (bytes) { return bytes; }
    } catch {
        // A browser that asks before a Range request, or no connection: try the copy
    }
    return fromFile(source.mirror);
}

/**
 * Cache Storage, where the browser has it
 * @returns The textures' cache, or undefined
 */
async function textureCache(): Promise<Cache | undefined> {
    try {
        return 'caches' in globalThis ? await caches.open(CACHE_NAME) : undefined;
    } catch {
        return undefined;
    }
}

/**
 * A texture kept in Cache Storage
 * @param cache - The textures' cache
 * @param key - The texture's key
 * @returns Its bytes, or undefined
 */
async function kept(cache: Cache | undefined, key: string): Promise<Uint8Array | undefined> {
    try {
        const response = await cache?.match(key);
        return response ? new Uint8Array(await response.arrayBuffer()) : undefined;
    } catch {
        return undefined;
    }
}

/**
 * A texture from the network, waiting for a free slot
 * @param jar - The jar's URL
 * @param source - The texture
 * @returns Its bytes, or undefined
 */
async function fetched(jar: string, source: TextureSource): Promise<Uint8Array | undefined> {
    try {
        return await queued(async () => fetchTexture(jar, source));
    } catch {
        return undefined;
    }
}

/**
 * Load a texture once: from the visit's copy, Cache Storage, or the network
 * @param jar - The jar's URL (part of the key: a new version is a new jar)
 * @param source - The texture
 * @returns Its `data:` URL, or undefined when it can't be had
 */
async function load(jar: string, source: TextureSource): Promise<string | undefined> {
    const key = textureKey(jar, source);
    const cache = await textureCache();
    const stored = await kept(cache, key);
    if (stored) { return pngUrl(stored); }
    const bytes = await fetched(jar, source);
    if (!bytes) { return undefined; }
    await cache?.put(key, new Response(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/png' } })).catch(() => { /* full: kept for the visit */ });
    return pngUrl(bytes);
}

/**
 * A texture as a `data:` URL, fetched once per visit
 * @param jar - The jar's URL
 * @param source - The texture
 * @returns Its URL, or undefined when it can't be had (tried again next visit)
 */
export async function loadTexture(jar: string, source: TextureSource): Promise<string | undefined> {
    const key = textureKey(jar, source);
    let found = loaded.get(key);
    if (!found) {
        found = load(jar, source);
        loaded.set(key, found);
    }
    return found;
}
