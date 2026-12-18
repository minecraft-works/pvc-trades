/**
 * Loads map art from the history Worker (ADR-049, docs/map-art.md): the
 * index once per page (and again after a failure), each picture once,
 * checked against its hash. Lazy: the history updates mark the rows with it
 * after the first data load, the trade details draw the pictures, and the
 * Map Art gallery lists them; the colour signatures and the groups made by
 * hand once, when the page is sorted by Similar.
 *
 * @module map-art/map-art-client
 */

import * as v from 'valibot';

import { type MapArtIndex, MapArtIndexSchema } from '../contracts/map-art-index.js';
import { inflateMapPicture, isMapPicture, mapPictureHash } from '../contracts/map-colors.js';
import { buildMapArtLookup, type MapArtLookup } from './map-art-index.js';
import { decodeMapSignature, type MapSignature } from './map-art-signature.js';

/** An index and the lookup built from it (by shop item), kept together */
export interface LoadedIndex {
    readonly index: MapArtIndex;
    readonly lookup: MapArtLookup;
}

/** The index, per history Worker URL */
const indexes = new Map<string, Promise<LoadedIndex | undefined>>();

/** The colour signatures, per history Worker URL */
const signatures = new Map<string, Promise<ReadonlyMap<string, MapSignature> | undefined>>();

/** The document of `GET /map-art/signatures`: a signature per published picture's hash (docs/map-art.md) */
const SignaturesSchema = v.looseObject({
    v: v.literal(1),
    signatures: v.record(v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/u)), v.string()),
});

/** The groups made by hand (each map's group, by hash), per history Worker URL */
const handGroups = new Map<string, Promise<ReadonlyMap<string, string> | undefined>>();

/** The document of `GET /map-art/groups`: each group made by hand with its maps (docs/map-art.md) */
const GroupsSchema = v.looseObject({
    v: v.literal(1),
    groups: v.record(v.string(), v.array(v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/u)))),
});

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

async function requestIndex(baseUrl: string): Promise<LoadedIndex | undefined> {
    const response = await fetch(new URL('map-art', baseUrl));
    if (!response.ok) { return undefined; }
    const parsed = v.safeParse(MapArtIndexSchema, await response.json());
    return parsed.success ? { index: parsed.output, lookup: buildMapArtLookup(parsed.output) } : undefined;
}

async function requestPicture(baseUrl: string, hash: string): Promise<Uint8Array | undefined> {
    const response = await fetch(new URL(`map-art/${hash}`, baseUrl));
    if (!response.ok) { return undefined; }
    const indices = await inflateMapPicture(new Uint8Array(await response.arrayBuffer()));
    return indices && isMapPicture(indices) && await mapPictureHash(indices) === hash ? indices : undefined;
}

/**
 * The map art index, loaded once per page
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns The index, or undefined when the Worker fails or answers nonsense
 */
export async function loadMapArtIndex(baseUrl: string): Promise<MapArtIndex | undefined> {
    const loaded = await cached(indexes, baseUrl, () => requestIndex(baseUrl));
    return loaded?.index;
}

async function requestSignatures(baseUrl: string): Promise<ReadonlyMap<string, MapSignature> | undefined> {
    const response = await fetch(new URL('map-art/signatures', baseUrl));
    if (!response.ok) { return undefined; }
    const parsed = v.safeParse(SignaturesSchema, await response.json());
    if (!parsed.success) { return undefined; }
    return new Map(Object.entries(parsed.output.signatures).flatMap(([hash, text]) => {
        const signature = decodeMapSignature(text);
        return signature ? [[hash, signature] as const] : [];
    }));
}

/**
 * The pictures' colour signatures, for the Similar order, loaded once per page
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns Signatures by picture hash (a picture signed later has none), or undefined when the Worker fails
 */
export function loadMapArtSignatures(baseUrl: string): Promise<ReadonlyMap<string, MapSignature> | undefined> {
    return cached(signatures, baseUrl, () => requestSignatures(baseUrl));
}

async function requestGroups(baseUrl: string): Promise<ReadonlyMap<string, string> | undefined> {
    const response = await fetch(new URL('map-art/groups', baseUrl));
    if (!response.ok) { return undefined; }
    const parsed = v.safeParse(GroupsSchema, await response.json());
    return parsed.success ? new Map(Object.entries(parsed.output.groups).flatMap(([id, maps]) => maps.map(hash => [hash, id] as const))) : undefined;
}

/**
 * The groups made by hand for the Similar order, loaded once per page
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns Each grouped map's group, by hash; undefined when the Worker fails
 */
export function loadMapArtGroups(baseUrl: string): Promise<ReadonlyMap<string, string> | undefined> {
    return cached(handGroups, baseUrl, () => requestGroups(baseUrl));
}

/**
 * Change the loaded groups in place, so the page shows a move at once (the Worker's copy is cached for minutes)
 * @param baseUrl - The history Worker (`historyUrl`)
 * @param change - Gives the new groups from the loaded ones
 */
export async function changeMapArtGroups(baseUrl: string, change: (groups: ReadonlyMap<string, string>) => ReadonlyMap<string, string>): Promise<void> {
    const loaded = await handGroups.get(baseUrl);
    handGroups.set(baseUrl, Promise.resolve(change(loaded ?? new Map<string, string>())));
}

/**
 * The pictures players sent, by shop item
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns The lookup, or undefined when the Worker fails or answers nonsense
 */
export async function loadMapArtLookup(baseUrl: string): Promise<MapArtLookup | undefined> {
    const loaded = await cached(indexes, baseUrl, () => requestIndex(baseUrl));
    return loaded?.lookup;
}

/**
 * The map art index with its lookup, as loaded (or as an arrangement changed
 * it): building the gallery with the kept lookup costs far less than without
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns Both, or undefined when the Worker fails or answers nonsense
 */
export async function loadMapArtIndexAndLookup(baseUrl: string): Promise<LoadedIndex | undefined> {
    return cached(indexes, baseUrl, () => requestIndex(baseUrl));
}

/**
 * Change the loaded index in place, so the page shows a larger picture saved or
 * removed by hand at once (the Worker's copy is cached for minutes). The new
 * index goes through JSON and the schema, as one from the Worker would
 * @param baseUrl - The history Worker (`historyUrl`)
 * @param change - Gives the new index from the loaded one
 */
export async function changeMapArtIndex(baseUrl: string, change: (index: MapArtIndex) => unknown): Promise<void> {
    const loaded = await indexes.get(baseUrl);
    if (!loaded) { return; }
    // Through JSON as the Worker's answer is: an empty square's undefined becomes null there
    const text = JSON.stringify(change(loaded.index));
    const parsed = v.safeParse(MapArtIndexSchema, JSON.parse(text));
    if (!parsed.success) { return; }
    indexes.set(baseUrl, Promise.resolve({ index: parsed.output, lookup: buildMapArtLookup(parsed.output) }));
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
