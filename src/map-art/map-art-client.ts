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
import { LoadCache } from '../load-cache.js';
import { buildMapArtLookup, type MapArtLookup } from './map-art-index.js';
import { decodeMapSignature, type MapSignature } from './map-art-signature.js';
import type { HandStacks } from './map-art-stacks.js';
import { readTwins, type Twins } from './map-art-twins.js';

/** An index and the lookup built from it (by shop item), kept together */
export interface LoadedIndex {
    readonly index: MapArtIndex;
    readonly lookup: MapArtLookup;
}

/** The index, per history Worker URL */
const indexes = new LoadCache<LoadedIndex>();

/** The colour signatures and the near copies among the pictures, per history Worker URL */
const signatures = new LoadCache<{ readonly signatures: ReadonlyMap<string, MapSignature>; readonly twins: Twins }>();

const Hash = v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/u));

/** The document of `GET /map-art/signatures`: a signature per published picture's hash, and the near copies among them (docs/map-art.md) */
const SignaturesSchema = v.looseObject({
    v: v.literal(1),
    signatures: v.record(Hash, v.string()),
    twins: v.optional(v.array(v.strictTuple([Hash, Hash, v.pipe(v.number(), v.safeInteger(), v.minValue(0))])), []),
});

/** What trusted players did by hand: each map's group, each photo's stack (by hash or key) */
interface HandMade {
    readonly groups: ReadonlyMap<string, string>;
    readonly stacks: HandStacks;
}

/** The groups and stacks made by hand, per history Worker URL */
const handMade = new LoadCache<HandMade>();

/** The document of `GET /map-art/groups`: each group made by hand with its maps, each stack with its photos (docs/map-art.md) */
const GroupsSchema = v.looseObject({
    v: v.literal(1),
    groups: v.record(v.string(), v.array(Hash)),
    stacks: v.optional(v.record(v.string(), v.array(Hash)), {}),
});

/** Pictures by Worker URL and hash */
const pictures = new LoadCache<Uint8Array>();

async function requestIndex(baseUrl: string): Promise<LoadedIndex | undefined> {
    const response = await fetch(new URL('map-art', baseUrl));
    if (!response.ok) { return undefined; }
    const parsed = v.safeParse(MapArtIndexSchema, await response.json());
    return parsed.success ? { index: parsed.output, lookup: buildMapArtLookup(parsed.output) } : undefined;
}

async function requestPicture(baseUrl: string, hash: string, signal?: AbortSignal): Promise<Uint8Array | undefined> {
    if (signal?.aborted) { return undefined; }
    const response = await fetch(new URL(`map-art/${hash}`, baseUrl), signal ? { signal } : undefined);
    if (!response.ok || signal?.aborted) { return undefined; }
    const indices = await inflateMapPicture(new Uint8Array(await response.arrayBuffer()));
    if (!indices || signal?.aborted) { return undefined; }
    return isMapPicture(indices) && await mapPictureHash(indices) === hash ? indices : undefined;
}

/**
 * The map art index, loaded once per page
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns The index, or undefined when the Worker fails or answers nonsense
 */
export async function loadMapArtIndex(baseUrl: string): Promise<MapArtIndex | undefined> {
    const loaded = await indexes.load(baseUrl, () => requestIndex(baseUrl));
    return loaded?.index;
}

async function requestSignatures(baseUrl: string): Promise<{ readonly signatures: ReadonlyMap<string, MapSignature>; readonly twins: Twins } | undefined> {
    const response = await fetch(new URL('map-art/signatures', baseUrl));
    if (!response.ok) { return undefined; }
    const parsed = v.safeParse(SignaturesSchema, await response.json());
    if (!parsed.success) { return undefined; }
    const decoded = new Map(Object.entries(parsed.output.signatures).flatMap(([hash, text]) => {
        const signature = decodeMapSignature(text);
        return signature ? [[hash, signature] as const] : [];
    }));
    return { signatures: decoded, twins: readTwins(parsed.output.twins) };
}

/**
 * The pictures' colour signatures, for the Similar order, loaded once per page
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns Signatures by picture hash (a picture signed later has none), or undefined when the Worker fails
 */
export async function loadMapArtSignatures(baseUrl: string): Promise<ReadonlyMap<string, MapSignature> | undefined> {
    const loaded = await signatures.load(baseUrl, () => requestSignatures(baseUrl));
    return loaded?.signatures;
}

/**
 * The near copies among the pictures, for the stacks (ADR-049 section 17), loaded with the signatures
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns Each map's near copies, or undefined when the Worker fails
 */
export async function loadMapArtTwins(baseUrl: string): Promise<Twins | undefined> {
    const loaded = await signatures.load(baseUrl, () => requestSignatures(baseUrl));
    return loaded?.twins;
}

/**
 * Each member's list, from lists by id: a map's group, a photo's stack
 * @param lists - Members by id
 * @returns Each member's id
 */
function byMember(lists: Readonly<Record<string, readonly string[]>>): ReadonlyMap<string, string> {
    return new Map(Object.entries(lists).flatMap(([id, members]) => members.map(hash => [hash, id] as const)));
}

async function requestHandMade(baseUrl: string): Promise<HandMade | undefined> {
    const response = await fetch(new URL('map-art/groups', baseUrl));
    if (!response.ok) { return undefined; }
    const parsed = v.safeParse(GroupsSchema, await response.json());
    if (!parsed.success) { return undefined; }
    return { groups: byMember(parsed.output.groups), stacks: byMember(parsed.output.stacks) };
}

/**
 * The groups made by hand for the Similar order, loaded once per page
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns Each grouped map's group, by hash; undefined when the Worker fails
 */
export async function loadMapArtGroups(baseUrl: string): Promise<ReadonlyMap<string, string> | undefined> {
    const loaded = await handMade.load(baseUrl, () => requestHandMade(baseUrl));
    return loaded?.groups;
}

/**
 * The stacks made by hand (section 17), loaded with the groups
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns Each such photo's stack, by hash or key; undefined when the Worker fails
 */
export async function loadMapArtStacks(baseUrl: string): Promise<HandStacks | undefined> {
    const loaded = await handMade.load(baseUrl, () => requestHandMade(baseUrl));
    return loaded?.stacks;
}

/**
 * Change the loaded groups in place, so the page shows a move at once (the Worker's copy is cached for minutes)
 * @param baseUrl - The history Worker (`historyUrl`)
 * @param change - Gives the new groups from the loaded ones
 */
export async function changeMapArtGroups(baseUrl: string, change: (groups: ReadonlyMap<string, string>) => ReadonlyMap<string, string>): Promise<void> {
    const loaded = await handMade.loaded(baseUrl);
    handMade.put(baseUrl, { stacks: loaded?.stacks ?? new Map<string, string>(), groups: change(loaded?.groups ?? new Map<string, string>()) });
}

/**
 * Change the loaded stacks made by hand in place, so the page shows a change at once
 * @param baseUrl - The history Worker (`historyUrl`)
 * @param change - Gives the new stacks from the loaded ones
 */
export async function changeMapArtStacks(baseUrl: string, change: (stacks: HandStacks) => HandStacks): Promise<void> {
    const loaded = await handMade.loaded(baseUrl);
    handMade.put(baseUrl, { groups: loaded?.groups ?? new Map<string, string>(), stacks: change(loaded?.stacks ?? new Map<string, string>()) });
}

/**
 * The pictures players sent, by shop item
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns The lookup, or undefined when the Worker fails or answers nonsense
 */
export async function loadMapArtLookup(baseUrl: string): Promise<MapArtLookup | undefined> {
    const loaded = await indexes.load(baseUrl, () => requestIndex(baseUrl));
    return loaded?.lookup;
}

/**
 * The map art index with its lookup, as loaded (or as an arrangement changed
 * it): building the gallery with the kept lookup costs far less than without
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns Both, or undefined when the Worker fails or answers nonsense
 */
export async function loadMapArtIndexAndLookup(baseUrl: string): Promise<LoadedIndex | undefined> {
    return indexes.load(baseUrl, () => requestIndex(baseUrl));
}

/**
 * The map art index with its lookup once some load of it succeeds: at once
 * when it is in, else when the next load does (the Map Art view's Try
 * again, a look back online)
 * @param baseUrl - The history Worker (`historyUrl`)
 * @returns Both
 */
export function whenMapArtIndexLoads(baseUrl: string): Promise<LoadedIndex> {
    return indexes.whenLoaded(baseUrl);
}

/**
 * Change the loaded index in place, so the page shows a larger picture saved or
 * removed by hand at once (the Worker's copy is cached for minutes). The new
 * index goes through JSON and the schema, as one from the Worker would
 * @param baseUrl - The history Worker (`historyUrl`)
 * @param change - Gives the new index from the loaded one
 */
export async function changeMapArtIndex(baseUrl: string, change: (index: MapArtIndex) => unknown): Promise<void> {
    const loaded = await indexes.loaded(baseUrl);
    if (!loaded) { return; }
    // Through JSON as the Worker's answer is: an empty square's undefined becomes null there
    const text = JSON.stringify(change(loaded.index));
    const parsed = v.safeParse(MapArtIndexSchema, JSON.parse(text));
    if (!parsed.success) { return; }
    indexes.put(baseUrl, { index: parsed.output, lookup: buildMapArtLookup(parsed.output) });
}

/**
 * A picture's colour indices
 * @param baseUrl - The history Worker (`historyUrl`)
 * @param hash - The picture's hash
 * @param signal - Aborts an in-flight fetch when the view hides or redraws
 * @returns The 16,384 indices, or undefined when it can't be loaded, was aborted, or isn't the picture its hash names
 */
export function loadMapPicture(baseUrl: string, hash: string, signal?: AbortSignal): Promise<Uint8Array | undefined> {
    if (signal?.aborted) { return Promise.resolve(undefined); }
    return pictures.load(`${baseUrl}\u0000${hash}`, () => requestPicture(baseUrl, hash, signal));
}
