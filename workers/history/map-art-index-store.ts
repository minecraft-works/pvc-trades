/**
 * The map art index built on write (ADR-055). `GET /map-art` serves a stored
 * copy: the state row, then the body's parts, instead of five whole tables on
 * every edge cache miss (and the edge cache is per data centre). Triggers on
 * the tables the index lists mark it dirty, whoever writes them: the sync
 * Worker's reports, the retention run (migration 0015). A GET that finds it
 * dirty rebuilds it, at most once per {@link REBUILD_INTERVAL_MS}; meanwhile
 * the stored copy is served. The text is what map-art-index.ts builds, byte
 * for byte, so its entity tag is the same as before it was stored.
 *
 * @module workers/history/map-art-index-store
 */

import { matchesEtag } from '../shared/http.js';
import type { D1Database } from './d1.js';
import { buildMapArtIndex, mapArtEntityTag } from './map-art-index.js';
import { numberOf, text } from './rows.js';

/** The index changes when a trusted player adds a picture: a quarter of an hour is soon enough */
const INDEX_CACHE_CONTROL = 'public, max-age=900, stale-while-revalidate=3600';

/** A dirty index is rebuilt at most this often: each build reads every row the index lists */
export const REBUILD_INTERVAL_MS = 5 * 60_000;

/**
 * UTF-16 code units of one stored part: at most 1.5 MB as UTF-8, under D1's
 * 2 MB per row (the index passed 1 MB in December 2026)
 */
export const PART_LENGTH = 500_000;

/** The stored index's state row */
interface IndexState {
    /** Entity tag of the stored body; undefined before the first build */
    readonly etag: string | undefined;
    /** Rows of `map_art_index_part` that hold it */
    readonly parts: number;
    /** A row it lists changed since its last build began */
    readonly dirty: boolean;
    /** When its last build began (ms since the epoch) */
    readonly builtAt: number;
}

/**
 * The parts of a text, each at most `length` code units, never between the two halves of a surrogate pair
 * @param body - Text
 * @param length - Most code units per part (at least 2)
 * @yields The parts, in order
 */
function* partsOf(body: string, length: number): Generator<string> {
    let start = 0;
    while (start < body.length) {
        let end = Math.min(start + length, body.length);
        // A pair that starts at the last code unit (a code point past U+FFFF) goes whole into the next part
        if ((body.codePointAt(end - 1) ?? 0) > 0xFF_FF) { end -= 1; }
        yield body.slice(start, end);
        start = end;
    }
}

/**
 * Split a text into parts of at most `length` code units, never between the two halves of a surrogate pair
 * @param body - Text
 * @param length - Most code units per part (at least 2)
 * @returns The parts, in order
 */
export function splitIntoParts(body: string, length: number = PART_LENGTH): string[] {
    return [...partsOf(body, length)];
}

async function readState(database: D1Database): Promise<IndexState> {
    const { results } = await database.prepare('SELECT etag, parts, dirty, built_at FROM map_art_index WHERE id = 1').all();
    const row = results[0] ?? {};
    const etag = text(row, 'etag');
    return { etag: etag === '' ? undefined : etag, parts: numberOf(row, 'parts') ?? 0, dirty: numberOf(row, 'dirty') !== 0, builtAt: numberOf(row, 'built_at') ?? 0 };
}

/**
 * Take the rebuild: of the requests that find the index due, only the one whose update matches the state it read
 * @param database - Database
 * @param state - The state it read
 * @param now - Current time (ms since the epoch)
 * @returns True when this request rebuilds
 */
async function claimRebuild(database: D1Database, state: IndexState, now: number): Promise<boolean> {
    const { results } = await database.prepare(`UPDATE map_art_index SET dirty = 0, built_at = ?1
        WHERE id = 1 AND dirty = 1 AND built_at = ?2 RETURNING id`).bind(now, state.builtAt).all();
    return results.length > 0;
}

/**
 * Mark the index dirty again after a failed build, so the next one is tried; best effort
 * @param database - Database
 */
async function markDirty(database: D1Database): Promise<void> {
    try {
        await database.prepare('UPDATE map_art_index SET dirty = 1 WHERE id = 1').run();
    } catch (error) {
        console.error('Marking the map art index dirty failed:', error);
    }
}

/**
 * Store a built index: its parts and its entity tag in one batch, so a reader sees all of one build
 * @param database - Database
 * @param body - The index's text
 * @param etag - Its entity tag
 */
async function storeIndex(database: D1Database, body: string, etag: string): Promise<void> {
    const parts = splitIntoParts(body);
    await database.batch([
        database.prepare('DELETE FROM map_art_index_part'),
        ...parts.map((part, index) => database.prepare('INSERT INTO map_art_index_part (part, etag, body) VALUES (?1, ?2, ?3)').bind(index, etag, part)),
        database.prepare('UPDATE map_art_index SET etag = ?1, parts = ?2 WHERE id = 1').bind(etag, parts.length),
    ]);
}

/**
 * Build the index and store it. A failed build marks it dirty again and
 * throws; a failed store is logged and the built index served all the same
 * @param database - Database
 * @returns The index's text and entity tag
 */
async function rebuild(database: D1Database): Promise<{ readonly body: string; readonly etag: string }> {
    let body: string;
    try {
        body = await buildMapArtIndex(database);
    } catch (error) {
        await markDirty(database);
        throw error;
    }
    const etag = await mapArtEntityTag(body);
    try {
        await storeIndex(database, body, etag);
    } catch (error) {
        console.error('Storing the map art index failed:', error);
        await markDirty(database);
    }
    return { body, etag };
}

/**
 * The stored body
 * @param database - Database
 * @param state - The state row, naming the build
 * @returns Its text, or undefined when another build replaced it since the state was read
 */
async function readStoredBody(database: D1Database, state: IndexState): Promise<string | undefined> {
    const { results } = await database.prepare('SELECT body FROM map_art_index_part WHERE etag = ?1 ORDER BY part').bind(state.etag ?? '').all();
    return results.length === state.parts ? results.map(row => text(row, 'body')).join('') : undefined;
}

/**
 * The index as an answer
 * @param body - Its text; undefined for 304
 * @param etag - Its entity tag
 * @returns Response without CORS headers
 */
function indexAnswer(body: string | undefined, etag: string): Response {
    const headers = { 'Content-Type': 'application/json', 'Cache-Control': INDEX_CACHE_CONTROL, 'ETag': etag };
    return new Response(body, { status: body === undefined ? 304 : 200, headers });
}

/**
 * Answer `GET /map-art` from the stored index, rebuilding it first when it is dirty and due;
 * without CORS headers (index.ts adds them)
 * @param request - Request, for its If-None-Match
 * @param database - Database
 * @param now - Current time (ms since the epoch)
 * @returns The index, or 304 for a current copy
 */
export async function respondMapArtIndex(request: Request, database: D1Database, now: number): Promise<Response> {
    const state = await readState(database);
    if (state.dirty && now - state.builtAt >= REBUILD_INTERVAL_MS && await claimRebuild(database, state, now)) {
        const { body, etag } = await rebuild(database);
        return indexAnswer(body, etag);
    }
    if (state.etag !== undefined) {
        if (matchesEtag(request, state.etag)) { return indexAnswer(undefined, state.etag); }
        const body = await readStoredBody(database, state);
        if (body !== undefined) { return indexAnswer(body, state.etag); }
    }
    // Not stored yet (its first build runs elsewhere), or replaced since the state was read: built for this request only
    const body = await buildMapArtIndex(database);
    return indexAnswer(body, await mapArtEntityTag(body));
}
