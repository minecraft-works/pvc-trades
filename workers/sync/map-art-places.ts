/**
 * Where map art hangs (ADR-049 section 10): the item frames players saw a
 * picture or a larger picture in, kept in the history Worker's D1 database
 * (`map_place`), which lists them in `GET /map-art`. A picture's first frame
 * comes with `POST /map-art`, a piece's with `POST /map-art/piece`, and the
 * frames seen later with `POST /map-art/seen`. Places of the accounts in
 * `TRUSTED_SHOP_REPORTERS` publish; anyone else's wait as pending and can't
 * change a published one.
 *
 * @module workers/sync/map-art-places
 */

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import type { MapArtSeen } from '../../src/contracts/map-art-reports.js';
import type { D1Database, D1PreparedStatement } from '../history/d1.js';
import { trimPlaces } from '../history/map-place-trim.js';

/** Most pending places kept; the newest stay */
const MAX_PENDING_PLACES = 1000;

/** A pending place is dropped after this long */
const PENDING_TTL_MS = 30 * 24 * 3_600_000;

/** A frame a picture (by hash) or a piece (by key) hangs in */
export interface MapPlace {
    readonly key: string;
    readonly world: string;
    readonly x: number;
    readonly y: number;
    readonly z: number;
}

/** Who reported places, and when */
export interface PlaceReporter {
    readonly by: string;
    readonly isTrusted: boolean;
    /** Current time (ms since the epoch) */
    readonly now: number;
}

/** Places sent with `POST /map-art/seen`, and who sent them */
export interface SeenSubmission {
    readonly by: string;
    /** The places, validated against `MapArtSeenSchema` */
    readonly seen: MapArtSeen;
    readonly trusted: ReadonlySet<string>;
    /** Current time (ms since the epoch) */
    readonly now: number;
}

/** The key is a picture or piece the database has (published or pending) */
const KNOWN = '(EXISTS (SELECT 1 FROM map_gallery WHERE hash = ?1) OR EXISTS (SELECT 1 FROM map_piece WHERE key = ?1))';

const INSERT = `INSERT INTO map_place (key, world, x, y, z, account, reported_at, pending)
    SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE ${KNOWN}`;

/**
 * Store places of pictures and pieces the database has. A trusted place
 * publishes and replaces the places within `PLACE_NEAR_BLOCKS` of it; anyone
 * else's waits and leaves a published place alone
 * @param database - Database
 * @param places - The places
 * @param reporter - Who reported them, and when
 * @returns Statements
 */
export function placeStatements(database: D1Database, places: readonly MapPlace[], reporter: PlaceReporter): D1PreparedStatement[] {
    const { by, isTrusted, now } = reporter;
    return places.flatMap(({ key, world, x, y, z }) => {
        const values = [key, world, x, y, z, by, now, isTrusted ? 0 : 1] as const;
        if (!isTrusted) { return [database.prepare(`${INSERT} ON CONFLICT (key, world, x, y, z) DO NOTHING`).bind(...values)]; }
        return [
            database.prepare(`DELETE FROM map_place WHERE key = ?1 AND world = ?2 AND abs(x - ?3) <= ?6 AND abs(y - ?4) <= ?6 AND abs(z - ?5) <= ?6
                AND NOT (x = ?3 AND y = ?4 AND z = ?5) AND ${KNOWN}`).bind(key, world, x, y, z, SYNC_LIMITS.PLACE_NEAR_BLOCKS),
            database.prepare(`${INSERT} ON CONFLICT (key, world, x, y, z) DO UPDATE SET
                account = excluded.account, reported_at = excluded.reported_at, pending = 0`).bind(...values),
        ];
    });
}

/**
 * Publish the pending places of trusted accounts, keep the newest published
 * places of the keys just reported, and drop pending ones past their time or count
 * @param database - Database
 * @param trusted - Trusted accounts
 * @param context - The time and the keys just reported
 * @param context.now - Current time (ms since the epoch)
 * @param context.keys - The pictures' hashes and pieces' keys this report touched
 * @returns Statements
 */
export function tidyPlaces(database: D1Database, trusted: ReadonlySet<string>, context: { readonly now: number; readonly keys: readonly string[] }): D1PreparedStatement[] {
    const { now, keys } = context;
    return [
        ...(trusted.size > 0
            ? [database.prepare('UPDATE map_place SET pending = 0 WHERE pending = 1 AND account IN (SELECT value FROM json_each(?1))').bind(JSON.stringify([...trusted]))]
            : []),
        ...trimPlaces(database, SYNC_LIMITS.MAX_PLACES_PER_PICTURE, keys),
        database.prepare('DELETE FROM map_place WHERE pending = 1 AND reported_at <= ?1').bind(now - PENDING_TTL_MS),
        database.prepare('DELETE FROM map_place WHERE pending = 1 AND rowid NOT IN (SELECT rowid FROM map_place WHERE pending = 1 ORDER BY reported_at DESC LIMIT ?1)')
            .bind(MAX_PENDING_PLACES),
    ];
}

/**
 * Store the places of `POST /map-art/seen`: those of pictures and pieces the
 * database doesn't have are left out
 * @param database - The history database
 * @param submission - The places, their account, the trusted accounts and the time
 * @returns Published from a trusted account, else pending
 */
export async function storeMapArtSeen(database: D1Database, submission: SeenSubmission): Promise<'published' | 'pending'> {
    const { by, seen, trusted, now } = submission;
    const isTrusted = trusted.has(by);
    const places = [
        ...seen.pictures.map(({ hash, seen: place }) => ({ key: hash, ...place })),
        ...seen.pieces.map(({ key, seen: place }) => ({ key, ...place })),
    ];
    await database.batch([...placeStatements(database, places, { by, isTrusted, now }), ...tidyPlaces(database, trusted, { now, keys: places.map(place => place.key) })]);
    return isTrusted ? 'published' : 'pending';
}
