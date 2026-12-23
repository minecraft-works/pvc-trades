/**
 * Map art for the page and the game mod (ADR-049, docs/map-art.md):
 * `GET /map-art`, the index of the published pictures (stored on write,
 * map-art-index-store.ts, ADR-055), `GET /map-art/<hash>`, one picture as raw
 * deflate, `GET /map-art/signatures`, the published pictures' colour
 * signatures for the page's Similar order (written by the hourly snapshot
 * job) with the near copies among them, and `GET /map-art/groups`, the groups
 * and stacks trusted players made by hand for the page. The sync Worker writes them (`POST /map-art`,
 * workers/sync/map-art-reports.ts); the daily retention run (retention.ts)
 * drops what nobody reported for a long time.
 *
 * @module workers/history/routes/map-art
 */

import { error } from '../../shared/http.js';
import type { Route } from '../../shared/router.js';
import type { D1Database } from '../d1.js';
import type { Env } from '../env.js';
import { MAP_ART_VERSION, mapArtEntityTag } from '../map-art-index.js';
import { respondMapArtIndex } from '../map-art-index-store.js';
import { runs, text } from '../rows.js';
import { withoutQuery } from './no-query.js';

/** Signatures come with the hourly snapshot job, and the page puts a picture without one last: an hour is soon enough */
const SIGNATURES_CACHE_CONTROL = 'public, max-age=3600, stale-while-revalidate=86400';

/** Groups change when a trusted player moves photos; the page that moved them shows it at once, the others within minutes */
const GROUPS_CACHE_CONTROL = 'public, max-age=300, stale-while-revalidate=60';

/** A picture never changes under its hash */
const PICTURE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

/** The published pictures: in the gallery, or a map of a shown larger picture */
const PUBLISHED = `SELECT hash FROM map_gallery WHERE pending = 0
    UNION SELECT c.hash FROM map_piece k JOIN map_piece_cell c ON c.key = k.key WHERE k.pending = 0`;

/**
 * Answer `GET /map-art/signatures`: the colour signature of every published
 * picture that has one (in the gallery or a shown larger picture), by hash,
 * and the near copies among them (section 17)
 * @param database - Database
 * @returns The signatures and near copies with their entity tag
 */
async function respondMapArtSignatures(database: D1Database): Promise<Response> {
    const { results } = await database.prepare(`SELECT p.hash, p.signature FROM map_picture p WHERE p.signature <> '' AND p.hash IN (${PUBLISHED})
        ORDER BY 1`).all();
    const signatures = Object.fromEntries(results.flatMap(row => (text(row, 'signature') === '' ? [] : [[text(row, 'hash'), text(row, 'signature')]])));
    // Every pair once (~one row each), kept when both maps are published: SQL that checks each pair
    // against the published pictures reads them all again per pair (8 million rows on the server's maps)
    const pairs = await database.prepare('SELECT a, b, pixels FROM map_twin ORDER BY a, b').all();
    const twins = pairs.results.flatMap(row => (text(row, 'a') in signatures && text(row, 'b') in signatures ? [[text(row, 'a'), text(row, 'b'), Number(row['pixels'])]] : []));
    const body = JSON.stringify({ v: MAP_ART_VERSION, signatures, twins });
    return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': SIGNATURES_CACHE_CONTROL, 'ETag': await mapArtEntityTag(body) } });
}

/**
 * Answer `GET /map-art/groups`: the groups made by hand, each with its maps,
 * and the stacks made by hand, each with its photos (section 17)
 * @param database - Database
 * @returns `{ v, groups: { <id>: [hash] }, stacks: { <id>: [photo] } }` with its entity tag
 */
async function respondMapArtGroups(database: D1Database): Promise<Response> {
    const { results } = await database.prepare('SELECT group_id, map FROM map_group_member ORDER BY group_id, map').all();
    // Ordered by group: each run of rows is one group
    const groups = Object.fromEntries(runs(results, row => text(row, 'group_id')).map(rows => [text(rows[0] ?? {}, 'group_id'), rows.map(row => text(row, 'map'))]));
    const stacked = await database.prepare('SELECT stack, photo FROM map_stack_member ORDER BY stack, photo').all();
    const stacks = Object.fromEntries(runs(stacked.results, row => text(row, 'stack')).map(rows => [text(rows[0] ?? {}, 'stack'), rows.map(row => text(row, 'photo'))]));
    const body = JSON.stringify({ v: MAP_ART_VERSION, groups, stacks });
    return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': GROUPS_CACHE_CONTROL, 'ETag': await mapArtEntityTag(body) } });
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
    if (typeof colors !== 'string') { return error(404, 'Not found'); }
    const bytes = Uint8Array.from(atob(colors), char => char.codePointAt(0) ?? 0);
    return new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': PICTURE_CACHE_CONTROL } });
}

/** The map art routes, answers without CORS headers */
export const MAP_ART_ROUTES: readonly Route<Env>[] = [
    { method: 'GET', path: '/map-art', handle: withoutQuery('map-art', (request, env) => respondMapArtIndex(request, env.DB, Date.now())) },
    { method: 'GET', path: '/map-art/groups', handle: withoutQuery('map-art/groups', (_request, env) => respondMapArtGroups(env.DB)) },
    { method: 'GET', path: '/map-art/signatures', handle: withoutQuery('map-art/signatures', (_request, env) => respondMapArtSignatures(env.DB)) },
    {
        method: 'GET',
        path: /^\/map-art\/(?<hash>[0-9a-f]{64})$/u,
        handle: withoutQuery('a map art picture', (_request, env, { hash }) => respondMapArtPicture(env.DB, hash ?? '')),
    },
];
