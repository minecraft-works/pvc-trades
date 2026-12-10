/**
 * Loads map art from the history Worker (ADR-049, docs/map-art.md): the
 * index once per page (and again after a failure), each picture once,
 * checked against its hash. Lazy: the history updates mark the rows with it
 * after the first data load, and the trade details draw the pictures.
 *
 * @module map-art/map-art-client
 */

import * as v from 'valibot';

import { buildMapArtLookup, MapArtIndexSchema, type MapArtLookup } from './map-art-index.js';
import { inflateMapPicture, isMapPicture, mapPictureHash } from './map-colors.js';

/** The index, per history Worker URL */
const indexes = new Map<string, Promise<MapArtLookup | undefined>>();

/** Pictures by Worker URL and hash */
const pictures = new Map<string, Promise<Uint8Array | undefined>>();

/**
 * Run a load, a failure counting as nothing loaded
 * @param load - Loads the value
 * @returns The value, or undefined when loading threw
 */
async function attempt<T>(load: () => Promise<T | undefined>): Promise<T | undefined> {
    try {
        return await load();
    } catch {
        return undefined;
    }
}

/**
 * A value from a cache of promises, loading it once; a failure is forgotten, so the next call tries again
 * @param cache - The cache
 * @param key - Its key
 * @param load - Loads the value
 * @returns The value, or undefined when loading failed
 */
async function cached<T>(cache: Map<string, Promise<T | undefined>>, key: string, load: () => Promise<T | undefined>): Promise<T | undefined> {
    let entry = cache.get(key);
    if (!entry) {
        entry = attempt(load);
        cache.set(key, entry);
    }
    const value = await entry;
    if (value === undefined && cache.get(key) === entry) { cache.delete(key); }
    return value;
}

async function requestIndex(baseUrl: string): Promise<MapArtLookup | undefined> {
    const response = await fetch(new URL('map-art', baseUrl));
    if (!response.ok) { return undefined; }
    const parsed = v.safeParse(MapArtIndexSchema, await response.json());
    return parsed.success ? buildMapArtLookup(parsed.output) : undefined;
}

async function requestPicture(baseUrl: string, hash: string): Promise<Uint8Array | undefined> {
    const response = await fetch(new URL(`map-art/${hash}`, baseUrl));
    if (!response.ok) { return undefined; }
    const indices = await inflateMapPicture(new Uint8Array(await response.arrayBuffer()));
    return indices && isMapPicture(indices) && await mapPictureHash(indices) === hash ? indices : undefined;
}

/**
 * The pictures players sent, by shop item
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns The lookup, or undefined when the Worker fails or answers nonsense
 */
export function loadMapArtLookup(baseUrl: string): Promise<MapArtLookup | undefined> {
    return cached(indexes, baseUrl, () => requestIndex(baseUrl));
}

/**
 * A picture's colour indices
 * @param baseUrl - The history Worker (`historyUrl`)
 * @param hash - The picture's hash
 * @returns The 16,384 indices, or undefined when it can't be loaded or isn't the picture its hash names
 */
export function loadMapPicture(baseUrl: string, hash: string): Promise<Uint8Array | undefined> {
    return cached(pictures, `${baseUrl}\u0000${hash}`, () => requestPicture(baseUrl, hash));
}
