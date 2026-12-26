/**
 * Collectables for the page (ADR-057 section 6): `GET /collectables`, the
 * server's own items players' game mods saw, each with the item frames and
 * displays it hangs in. The sync Worker writes them (`POST /collectables`,
 * workers/sync/collectables.ts).
 *
 * @module workers/history/routes/collectables
 */

import * as v from 'valibot';

import { COLLECTABLES_VERSION, CollectablesIndexSchema } from '../../../src/contracts/collectables.js';
import { SYNC_LIMITS } from '../../../src/contracts/limits.js';
import { sha1Hex } from '../../shared/http.js';
import type { Route } from '../../shared/router.js';
import type { D1Database } from '../d1.js';
import type { Env } from '../env.js';
import { numberOf, type Row, runs, text } from '../rows.js';
import { withoutQuery } from './no-query.js';

/** Items come as players walk around: ten minutes is soon enough, and keeps D1 reads low */
const COLLECTABLES_CACHE_CONTROL = 'public, max-age=600, stale-while-revalidate=3600';

/** What a column that isn't JSON reads as: no schema accepts it */
const NOT_JSON = Symbol('not JSON');

/** A place as stored, checked with its item against the contract */
interface Place { readonly world: string; readonly x: number; readonly y: number; readonly z: number }

/**
 * A JSON column
 * @param row - Row
 * @param column - Column
 * @returns Its value, or {@link NOT_JSON}
 */
function jsonOf(row: Row, column: string): unknown {
    try {
        return JSON.parse(text(row, column));
    } catch {
        return NOT_JSON;
    }
}

/**
 * The published places, by item key, newest first
 * @param database - Database
 * @returns Places by key
 */
async function placesByKey(database: D1Database): Promise<ReadonlyMap<string, readonly Place[]>> {
    const { results } = await database.prepare('SELECT key, world, x, y, z FROM collectable_place WHERE pending = 0 ORDER BY key, reported_at DESC').all();
    // Ordered by key: each run of rows is one item's places
    return new Map(runs(results, row => text(row, 'key')).map(rows => [text(rows[0] ?? {}, 'key'), rows.map((row): Place => ({
        world: text(row, 'world'), x: numberOf(row, 'x') ?? 0, y: numberOf(row, 'y') ?? 0, z: numberOf(row, 'z') ?? 0,
    }))]));
}

/**
 * Answer `GET /collectables`: the newest published collectables with their places
 * @param database - Database
 * @returns `{ v, items }` with its entity tag; a row the schema refuses is left out
 */
async function respondCollectables(database: D1Database): Promise<Response> {
    const [{ results }, places] = await Promise.all([
        database.prepare('SELECT key, type, name, lore, enchant, effects, color, first_at, last_at FROM collectable WHERE pending = 0 ORDER BY last_at DESC LIMIT ?1')
            .bind(SYNC_LIMITS.MAX_COLLECTABLES).all(),
        placesByKey(database),
    ]);
    const items = results.flatMap(row => {
        const color = numberOf(row, 'color');
        const item = {
            type: text(row, 'type'),
            name: text(row, 'name'),
            lore: jsonOf(row, 'lore'),
            enchant: jsonOf(row, 'enchant'),
            effects: jsonOf(row, 'effects'),
            ...(color !== undefined && color >= 0 && { color }),
            first: numberOf(row, 'first_at'),
            last: numberOf(row, 'last_at'),
            places: places.get(text(row, 'key')) ?? [],
        };
        const parsed = v.safeParse(CollectablesIndexSchema.entries.items.item, item);
        return parsed.success ? [parsed.output] : [];
    });
    const body = JSON.stringify({ v: COLLECTABLES_VERSION, items });
    const digest = await sha1Hex(body);
    const etag = `"c${String(COLLECTABLES_VERSION)}-${digest.slice(0, 16)}"`;
    return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': COLLECTABLES_CACHE_CONTROL, 'ETag': etag } });
}

/** The collectables route, its answer without CORS headers */
export const COLLECTABLES_ROUTES: readonly Route<Env>[] = [
    { method: 'GET', path: '/collectables', handle: withoutQuery('collectables', (_request, env) => respondCollectables(env.DB)) },
];
