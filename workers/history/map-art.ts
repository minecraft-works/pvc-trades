/**
 * Map art pictures for the page and the game mod (ADR-049, docs/map-art.md):
 * `GET /map-art`, the index of the published pictures (by shop and item, with
 * the bundles of maps trade windows showed, the gallery of every picture, the
 * larger pictures, and the item frames each hangs in), and
 * `GET /map-art/<hash>`, one picture as raw deflate, and
 * `GET /map-art/signatures`, the published pictures' colour signatures for the
 * page's Similar order (written by the hourly snapshot job), and
 * `GET /map-art/groups`, the groups trusted players made by hand for that order. The sync Worker writes
 * them (`POST /map-art`, workers/sync/map-art-reports.ts); the daily
 * retention run here drops what nobody reported for a long time.
 *
 * @module workers/history/map-art
 */

import type { D1Database } from './d1.js';

/** Version of the index's shape (docs/map-art.md) */
const MAP_ART_VERSION = 1;

/** The index changes when a trusted player adds a picture: five minutes is soon enough */
const INDEX_CACHE_CONTROL = 'public, max-age=900, stale-while-revalidate=3600';

/** Signatures come with the hourly snapshot job, and the page puts a picture without one last: an hour is soon enough */
const SIGNATURES_CACHE_CONTROL = 'public, max-age=3600, stale-while-revalidate=86400';

/** Groups change when a trusted player moves photos; the page that moved them shows it at once, the others within minutes */
const GROUPS_CACHE_CONTROL = 'public, max-age=300, stale-while-revalidate=60';

/** A picture never changes under its hash */
const PICTURE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const DAY_MS = 86_400_000;

/**
 * A time as the index gives it: the day only, so the public index doesn't say
 * to the second when a player stood at a frame (the database keeps the time)
 * @param ms - Time (ms since the epoch)
 * @returns The start of its UTC day, unix seconds
 */
function toDay(ms: number): number {
    return Math.floor(ms / DAY_MS) * (DAY_MS / 1000);
}

/** A published picture nobody reported for this long is dropped (the shop may have sold out or gone) */
const PUBLISHED_TTL_MS = 180 * DAY_MS;

/** A pending picture is dropped after this long (as the sync Worker does when it writes) */
const PENDING_TTL_MS = 30 * DAY_MS;

/** An item of a shop in the index */
interface IndexItem {
    readonly type: string;
    readonly name: string;
    /** Hashes; a bundle's slot nobody sent is undefined, which JSON writes as null */
    readonly pictures: readonly (string | undefined)[];
}

/** A shop in the index */
interface IndexShop {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
    readonly items: readonly IndexItem[];
}

/** A place in the index: a frame a picture or piece hangs in */
interface IndexPlace {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
    /** Last reported, unix seconds */
    readonly at: number;
}

/** A picture in the index's gallery */
interface GalleryEntry {
    readonly hash: string;
    readonly name: string;
    readonly seen?: { readonly x: number; readonly y: number; readonly z: number; readonly world: string };
    readonly places: readonly IndexPlace[];
    /** Last sent, unix seconds */
    readonly at: number;
    /** First found, unix seconds (the day) */
    readonly first?: number;
}

/** A published row */
interface PictureRow {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
    readonly type: string;
    readonly name: string;
    readonly part: number;
    /** Maps in the bundle; 0 for a filled map */
    readonly parts: number;
    readonly hash: string;
}

/**
 * A row's text column
 * @param row - Row
 * @param column - Column
 * @returns Its text, or '' when it isn't text
 */
function text(row: Readonly<Record<string, unknown>>, column: string): string {
    const value = row[column];
    return typeof value === 'string' ? value : '';
}

/**
 * A row's number column
 * @param row - Row
 * @param column - Column
 * @returns Its number, or undefined when it isn't one
 */
function numberOf(row: Readonly<Record<string, unknown>>, column: string): number | undefined {
    const value = row[column];
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/**
 * A published row, typed
 * @param row - Row of `map_art`
 * @returns The row, or undefined when its place is not numbers
 */
function toPictureRow(row: Readonly<Record<string, unknown>>): PictureRow | undefined {
    const [x, y, z] = [numberOf(row, 'x'), numberOf(row, 'y'), numberOf(row, 'z')];
    if (x === undefined || y === undefined || z === undefined) { return undefined; }
    return {
        x, y, z,
        world: text(row, 'world'), type: text(row, 'type'), name: text(row, 'name'),
        part: numberOf(row, 'part') ?? 0, parts: numberOf(row, 'parts') ?? 0, hash: text(row, 'hash'),
    };
}

/**
 * Split a sorted list into runs of the same key
 * @param items - Items, sorted so equal keys are together
 * @param key - Key of an item
 * @returns The runs, in order
 */
function runs<T>(items: readonly T[], key: (item: T) => string): readonly (readonly T[])[] {
    const starts = items.flatMap((item, index) => {
        const previous = items[index - 1];
        return previous === undefined || key(previous) !== key(item) ? [index] : [];
    });
    return starts.map((start, index) => items.slice(start, starts[index + 1] ?? items.length));
}

/**
 * One item of a shop: a filled map's pictures newest first, a bundle's by slot
 * @param rows - The item's rows, ordered by part and newest first
 * @returns The item, or undefined without rows
 */
function toItem(rows: readonly PictureRow[]): IndexItem | undefined {
    const [first] = rows;
    if (!first) { return undefined; }
    if (first.type === 'FILLED_MAP') { return { type: first.type, name: first.name, pictures: rows.map(row => row.hash) }; }
    const parts = first.parts || Math.max(...rows.map(row => row.part)) + 1;
    return {
        type: first.type,
        name: first.name,
        pictures: Array.from({ length: parts }, (_unused, part) => rows.find(row => row.part === part)?.hash),
    };
}

/**
 * Group the published rows by shop and item
 * @param rows - Rows ordered by place, item, part and newest first
 * @returns The index's shops
 */
function groupRows(rows: readonly Readonly<Record<string, unknown>>[]): IndexShop[] {
    const pictures = rows.map(row => toPictureRow(row)).filter(row => row !== undefined);
    return runs(pictures, row => [row.world, row.x, row.y, row.z].join(',')).flatMap((shop) => {
        const [first] = shop;
        if (!first) { return []; }
        const items = runs(shop, row => `${row.type}\u0000${row.name}`).map(item => toItem(item)).filter(item => item !== undefined);
        return [{ x: first.x, y: first.y, z: first.z, world: first.world, items }];
    });
}

/**
 * Add the bundles of maps trade windows showed that have no pictures yet:
 * their slots, all empty, so the page knows they are map art
 * @param shops - The index's shops from the published pictures
 * @param rows - Rows of `map_bundle`
 * @returns The shops with those bundles
 */
function addBundles(shops: readonly IndexShop[], rows: readonly Readonly<Record<string, unknown>>[]): readonly IndexShop[] {
    const placeOf = (shop: Readonly<{ world: string; x: number; y: number; z: number }>): string => [shop.world, shop.x, shop.y, shop.z].join(',');
    const bundles = rows.flatMap((row) => {
        const [x, y, z, maps] = [numberOf(row, 'x'), numberOf(row, 'y'), numberOf(row, 'z'), numberOf(row, 'maps')];
        if (x === undefined || y === undefined || z === undefined || maps === undefined) { return []; }
        const shop = { x, y, z, world: text(row, 'world') };
        return [{ shop, place: placeOf(shop), item: { type: text(row, 'type'), name: text(row, 'name'), pictures: Array.from<string | undefined>({ length: maps }) } }];
    });
    const extended = shops.map((shop) => {
        const place = placeOf(shop);
        const added = bundles.filter(bundle => bundle.place === place
            && !shop.items.some(item => item.type === bundle.item.type && item.name === bundle.item.name));
        return added.length === 0 ? shop : { ...shop, items: [...shop.items, ...added.map(bundle => bundle.item)] };
    });
    const known = new Set(shops.map(shop => placeOf(shop)));
    const others = runs(bundles.filter(bundle => !known.has(bundle.place)), bundle => bundle.place)
        .flatMap(run => (run[0] ? [{ ...run[0].shop, items: run.map(bundle => bundle.item) }] : []));
    return [...extended, ...others];
}

/**
 * A short entity tag of a body
 * @param body - Body text
 * @returns Quoted tag
 */
async function entityTag(body: string): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(body)));
    return `"m${String(MAP_ART_VERSION)}-${[...digest.subarray(0, 8)].map(byte => byte.toString(16).padStart(2, '0')).join('')}"`;
}

/**
 * The published places by key, newest first
 * @param rows - Rows of `map_place`, ordered by key and newest first
 * @returns Places by picture hash or piece key
 */
function toPlaces(rows: readonly Readonly<Record<string, unknown>>[]): ReadonlyMap<string, readonly IndexPlace[]> {
    const places = rows.flatMap((row) => {
        const [x, y, z, at] = [numberOf(row, 'x'), numberOf(row, 'y'), numberOf(row, 'z'), numberOf(row, 'reported_at')];
        if (x === undefined || y === undefined || z === undefined || at === undefined) { return []; }
        return [{ key: text(row, 'key'), place: { x, y, z, world: text(row, 'world'), at: toDay(at) } }];
    });
    return new Map(runs(places, entry => entry.key).map(run => [run[0]?.key ?? '', run.map(entry => entry.place)]));
}

/**
 * The gallery: every published picture, newest first
 * @param rows - Rows of `map_gallery`
 * @param places - The published places by hash
 * @returns The index's gallery entries
 */
function toGallery(rows: readonly Readonly<Record<string, unknown>>[], places: ReadonlyMap<string, readonly IndexPlace[]>): readonly GalleryEntry[] {
    return rows.flatMap((row) => {
        const [x, y, z, at] = [numberOf(row, 'x'), numberOf(row, 'y'), numberOf(row, 'z'), numberOf(row, 'reported_at')];
        if (x === undefined || y === undefined || z === undefined || at === undefined) { return []; }
        const world = text(row, 'world');
        const hash = text(row, 'hash');
        const first = numberOf(row, 'first_seen');
        return [{
            hash,
            name: text(row, 'name'),
            ...(world !== '' && { seen: { x, y, z, world } }),
            places: places.get(hash) ?? [],
            at: toDay(at),
            ...(first !== undefined && { first: toDay(first) }),
        }];
    });
}

/**
 * The larger pictures: every published piece, newest first
 * @param rows - Rows of `map_piece`
 * @param places - The published places by key
 * @returns The index's pieces
 */
function toPieces(rows: readonly Readonly<Record<string, unknown>>[], places: ReadonlyMap<string, readonly IndexPlace[]>): readonly unknown[] {
    return rows.flatMap((row) => {
        const [width, height, x, y, z, at] = ['width', 'height', 'x', 'y', 'z', 'reported_at'].map(column => numberOf(row, column));
        if (width === undefined || height === undefined || x === undefined || y === undefined || z === undefined || at === undefined) { return []; }
        let cells: unknown;
        try {
            cells = JSON.parse(text(row, 'cells'));
        } catch {
            return [];
        }
        if (!Array.isArray(cells) || cells.length !== width * height) { return []; }
        const key = text(row, 'key');
        const world = text(row, 'world');
        return [{ name: text(row, 'name'), ...(world !== '' && { seen: { x, y, z, world } }), places: places.get(key) ?? [], at: toDay(at), key, width, height, cells }];
    });
}

/**
 * Answer `GET /map-art`, without CORS headers; index.ts adds them and answers 304 for a current copy
 * @param database - Database
 * @returns The index with its entity tag
 */
async function respondMapArtIndex(database: D1Database): Promise<Response> {
    const [linked, gallery, pieces, places, bundles] = await Promise.all([
        database.prepare(`SELECT world, x, y, z, type, name, part, parts, hash FROM map_art
            ORDER BY world, x, y, z, type, name, part, reported_at DESC, hash`).all(),
        database.prepare(`SELECT g.hash, g.name, g.world, g.x, g.y, g.z, g.reported_at, p.first_seen FROM map_gallery g
            JOIN map_picture p ON p.hash = g.hash WHERE g.pending = 0 ORDER BY g.reported_at DESC, g.hash`).all(),
        database.prepare(`SELECT key, width, height, cells, name, world, x, y, z, reported_at FROM map_piece
            WHERE pending = 0 ORDER BY reported_at DESC, key`).all(),
        database.prepare(`SELECT key, world, x, y, z, reported_at FROM map_place
            WHERE pending = 0 ORDER BY key, reported_at DESC, world, x, y, z`).all(),
        database.prepare('SELECT world, x, y, z, type, name, maps FROM map_bundle WHERE pending = 0 ORDER BY world, x, y, z, type, name').all(),
    ]);
    const byKey = toPlaces(places.results);
    const body = JSON.stringify({ v: MAP_ART_VERSION, shops: addBundles(groupRows(linked.results), bundles.results), gallery: toGallery(gallery.results, byKey), pieces: toPieces(pieces.results, byKey) });
    return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': INDEX_CACHE_CONTROL, ETag: await entityTag(body) } });
}

/**
 * Answer `GET /map-art/signatures`: the colour signature of every published
 * picture that has one (in the gallery or a shown larger picture), by hash
 * @param database - Database
 * @returns The signatures with their entity tag
 */
async function respondMapArtSignatures(database: D1Database): Promise<Response> {
    const { results } = await database.prepare(`SELECT p.hash, p.signature FROM map_gallery g JOIN map_picture p ON p.hash = g.hash
            WHERE g.pending = 0 AND p.signature <> ''
        UNION SELECT p.hash, p.signature FROM map_piece k JOIN map_piece_cell c ON c.key = k.key JOIN map_picture p ON p.hash = c.hash
            WHERE k.pending = 0 AND p.signature <> ''
        ORDER BY 1`).all();
    const signatures = Object.fromEntries(results.flatMap(row => (text(row, 'signature') === '' ? [] : [[text(row, 'hash'), text(row, 'signature')]])));
    const body = JSON.stringify({ v: MAP_ART_VERSION, signatures });
    return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': SIGNATURES_CACHE_CONTROL, ETag: await entityTag(body) } });
}

/**
 * Answer `GET /map-art/groups`: the groups made by hand, each with its maps
 * @param database - Database
 * @returns `{ v, groups: { <id>: [hash] } }` with its entity tag
 */
async function respondMapArtGroups(database: D1Database): Promise<Response> {
    const { results } = await database.prepare('SELECT group_id, map FROM map_group_member ORDER BY group_id, map').all();
    // Ordered by group: each run of rows is one group
    const groups = Object.fromEntries(runs(results, row => text(row, 'group_id')).map(rows => [text(rows[0] ?? {}, 'group_id'), rows.map(row => text(row, 'map'))]));
    const body = JSON.stringify({ v: MAP_ART_VERSION, groups });
    return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': GROUPS_CACHE_CONTROL, ETag: await entityTag(body) } });
}

/**
 * Answer `GET /map-art/<hash>`: a published picture, raw deflate
 * @param database - Database
 * @param hash - SHA-256 of the picture's indices, lowercase hex
 * @returns The picture, or 404 when no published row uses it
 */
async function respondMapArtPicture(database: D1Database, hash: string): Promise<Response> {
    const { results } = await database.prepare(`SELECT colors FROM map_picture WHERE hash = ?1
        AND (EXISTS (SELECT 1 FROM map_art WHERE hash = ?1) OR EXISTS (SELECT 1 FROM map_gallery WHERE hash = ?1 AND pending = 0)
            OR EXISTS (SELECT 1 FROM map_piece_cell c CROSS JOIN map_piece p ON p.key = c.key WHERE c.hash = ?1 AND p.pending = 0))`).bind(hash).all();
    const colors = results[0]?.['colors'];
    if (typeof colors !== 'string') {
        return Response.json({ error: 'Not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });
    }
    const bytes = Uint8Array.from(atob(colors), char => char.codePointAt(0) ?? 0);
    return new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': PICTURE_CACHE_CONTROL } });
}

/**
 * The map art answer a request asks for
 * @param url - Request URL
 * @param database - Database
 * @returns Reader of the answer, an error message with its status, or undefined for a path that isn't map art's
 */
export function routeMapArt(url: URL, database: D1Database): (() => Promise<Response>) | { readonly status: number; readonly message: string } | undefined {
    if (url.pathname === '/map-art') {
        return url.search === '' ? () => respondMapArtIndex(database) : { status: 400, message: 'map-art takes no query' };
    }
    if (url.pathname === '/map-art/groups') {
        return url.search === '' ? () => respondMapArtGroups(database) : { status: 400, message: 'map-art/groups takes no query' };
    }
    if (url.pathname === '/map-art/signatures') {
        return url.search === '' ? () => respondMapArtSignatures(database) : { status: 400, message: 'map-art/signatures takes no query' };
    }
    const hash = /^\/map-art\/(?<hash>[0-9a-f]{64})$/u.exec(url.pathname)?.groups?.['hash'];
    if (hash === undefined) { return undefined; }
    return url.search === '' ? () => respondMapArtPicture(database, hash) : { status: 400, message: 'a map art picture takes no query' };
}

/**
 * A condition: a picture or piece was seen in an item frame lately, however long ago it was sent
 * @param column - The column with its hash or key
 * @returns SQL, with the cutoff as `?1`
 */
function seenLately(column: string): string {
    return `EXISTS (SELECT 1 FROM map_place p WHERE p.key = ${column} AND p.pending = 0 AND p.reported_at >= ?1)`;
}

/**
 * Drop pictures nobody reported for long, pending ones past their time, and the pictures no row uses
 * @param database - Database
 * @param now - Current time in unix seconds
 */
export async function deleteOldMapArt(database: D1Database, now: number): Promise<void> {
    const nowMs = now * 1000;
    await database.batch([
        database.prepare('DELETE FROM map_art WHERE reported_at < ?1').bind(nowMs - PUBLISHED_TTL_MS),
        database.prepare('DELETE FROM map_art_pending WHERE reported_at < ?1').bind(nowMs - PENDING_TTL_MS),
        database.prepare('DELETE FROM map_bundle WHERE reported_at < CASE pending WHEN 0 THEN ?1 ELSE ?2 END')
            .bind(nowMs - PUBLISHED_TTL_MS, nowMs - PENDING_TTL_MS),
        database.prepare('DELETE FROM map_place WHERE reported_at < CASE pending WHEN 0 THEN ?1 ELSE ?2 END')
            .bind(nowMs - PUBLISHED_TTL_MS, nowMs - PENDING_TTL_MS),
        database.prepare(`DELETE FROM map_gallery WHERE reported_at < CASE pending WHEN 0 THEN ?1 ELSE ?2 END
            AND NOT ${seenLately('map_gallery.hash')}`).bind(nowMs - PUBLISHED_TTL_MS, nowMs - PENDING_TTL_MS),
        // A shown piece laid out by hand stays while its maps do: nobody may report its frames
        database.prepare(`DELETE FROM map_piece WHERE reported_at < CASE pending WHEN 1 THEN ?2 ELSE ?1 END
            AND NOT (by_hand = 1 AND pending = 0) AND NOT ${seenLately('map_piece.key')}`).bind(nowMs - PUBLISHED_TTL_MS, nowMs - PENDING_TTL_MS),
        database.prepare('DELETE FROM map_piece_cell WHERE key NOT IN (SELECT key FROM map_piece)'),
        database.prepare('DELETE FROM map_place WHERE key NOT IN (SELECT hash FROM map_gallery) AND key NOT IN (SELECT key FROM map_piece)'),
        database.prepare(`DELETE FROM map_picture WHERE hash NOT IN (SELECT hash FROM map_art)
            AND hash NOT IN (SELECT hash FROM map_art_pending) AND hash NOT IN (SELECT hash FROM map_gallery)
            AND hash NOT IN (SELECT hash FROM map_piece_cell)`),
        // A dropped picture leaves its group made by hand (the log keeps it), and an empty group goes
        database.prepare('DELETE FROM map_group_member WHERE map NOT IN (SELECT hash FROM map_picture)'),
        database.prepare('DELETE FROM map_group WHERE id NOT IN (SELECT group_id FROM map_group_member)'),
    ]);
}
