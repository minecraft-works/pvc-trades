/**
 * Map art pictures the game mod reports (ADR-049, `POST /map-art`): checked
 * here and written to the history Worker's D1 database, which serves them
 * (`GET /map-art`, workers/history/map-art.ts). D1 takes the writes one at a
 * time, so no Durable Object is needed. Pictures of the accounts in
 * `TRUSTED_SHOP_REPORTERS` publish; anyone else's wait as pending (as shop
 * reports do, ADR-048) and publish with the next report once trusted.
 *
 * @module workers/sync/map-art-reports
 */

import { inflateMapPicture, isMapPicture, mapPictureHash } from '../../src/map-art/map-colors.js';
import { isBundleType, type MapArtReport } from '../../src/sync/sync-protocol.js';
import type { D1Database, D1PreparedStatement } from '../history/d1.js';

/** Most pending pictures kept; the newest stay */
const MAX_PENDING_PICTURES = 500;

/** Most pictures a filled map's name keeps at one shop (the parts of a large piece); the newest stay */
export const MAX_PICTURES_PER_NAME = 16;

/** A pending picture is dropped after this long */
const PENDING_TTL_MS = 30 * 24 * 3_600_000;

const COLUMNS = 'world, x, y, z, type, name, part, hash, parts, map_id, account, reported_at';

const UPSERT = `ON CONFLICT (world, x, y, z, type, name, part, hash) DO UPDATE SET
    parts = excluded.parts, map_id = excluded.map_id, account = excluded.account, reported_at = excluded.reported_at
    WHERE excluded.reported_at >= map_art.reported_at`;

/** Rows of the same shop item and slot as `map_art`'s row */
const SAME_SLOT = `n.world = map_art.world AND n.x = map_art.x AND n.y = map_art.y AND n.z = map_art.z
    AND n.type = map_art.type AND n.name = map_art.name AND n.part = map_art.part`;

/** `n` is newer than `map_art`'s row (the hash breaks ties) */
const NEWER = '(n.reported_at > map_art.reported_at OR (n.reported_at = map_art.reported_at AND n.hash > map_art.hash))';

/** What a report came to */
export type MapArtOutcome = 'published' | 'pending' | 'invalid';

/** A report and who sent it */
export interface MapArtSubmission {
    /** The reporting account */
    readonly by: string;
    /** The report, validated against `MapArtReportSchema` */
    readonly report: MapArtReport;
    /** Accounts whose pictures publish */
    readonly trusted: ReadonlySet<string>;
    /** Current time (ms since the epoch) */
    readonly now: number;
}

/**
 * Decode base64
 * @param text - Base64
 * @returns Bytes, or undefined when it is not base64
 */
function fromBase64(text: string): Uint8Array<ArrayBuffer> | undefined {
    try {
        return Uint8Array.from(atob(text), char => char.codePointAt(0) ?? 0);
    } catch {
        return undefined;
    }
}

/**
 * Publish one report: a bundle's slot keeps its newest picture and loses slots past its size
 * @param database - Database
 * @param report - The report
 * @param row - Its values, in {@link COLUMNS} order
 * @returns Statements
 */
function publish(database: D1Database, report: MapArtReport, row: readonly (string | number)[]): D1PreparedStatement[] {
    const upsert = database.prepare(`INSERT INTO map_art (${COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12) ${UPSERT}`).bind(...row);
    if (!isBundleType(report.item.type) || report.parts === undefined) { return [upsert]; }
    const item = [report.world, report.x, report.y, report.z, report.item.type, report.item.name] as const;
    return [
        upsert,
        database.prepare('DELETE FROM map_art WHERE world = ?1 AND x = ?2 AND y = ?3 AND z = ?4 AND type = ?5 AND name = ?6 AND part >= ?7').bind(...item, report.parts),
        database.prepare('UPDATE map_art SET parts = ?7 WHERE world = ?1 AND x = ?2 AND y = ?3 AND z = ?4 AND type = ?5 AND name = ?6').bind(...item, report.parts),
    ];
}

/**
 * Publish the pending pictures of trusted accounts
 * @param database - Database
 * @param trusted - Trusted accounts
 * @returns Statements
 */
function promote(database: D1Database, trusted: ReadonlySet<string>): D1PreparedStatement[] {
    const accounts = JSON.stringify([...trusted]);
    return [
        database.prepare(`INSERT INTO map_art (${COLUMNS}) SELECT ${COLUMNS} FROM map_art_pending
            WHERE account IN (SELECT value FROM json_each(?1)) ORDER BY reported_at ${UPSERT}`).bind(accounts),
        database.prepare('DELETE FROM map_art_pending WHERE account IN (SELECT value FROM json_each(?1))').bind(accounts),
    ];
}

/**
 * Keep what the published pictures may hold: a bundle's slot its newest
 * picture, a filled map's name its newest {@link MAX_PICTURES_PER_NAME}
 * @param database - Database
 * @returns Statements
 */
function tidy(database: D1Database): D1PreparedStatement[] {
    return [
        database.prepare(`DELETE FROM map_art WHERE type <> 'FILLED_MAP'
            AND EXISTS (SELECT 1 FROM map_art n WHERE ${SAME_SLOT} AND ${NEWER})`),
        database.prepare(`DELETE FROM map_art WHERE type = 'FILLED_MAP'
            AND (SELECT count(*) FROM map_art n WHERE ${SAME_SLOT} AND ${NEWER}) >= ?1`).bind(MAX_PICTURES_PER_NAME),
    ];
}

/**
 * Keep a picture of an account that is not trusted, apart from the published ones
 * @param database - Database
 * @param row - Its values, in {@link COLUMNS} order
 * @param now - Current time (ms since the epoch)
 * @returns Statements
 */
function keepPending(database: D1Database, row: readonly (string | number)[], now: number): D1PreparedStatement[] {
    return [
        database.prepare(`INSERT OR REPLACE INTO map_art_pending (${COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)`).bind(...row),
        database.prepare('DELETE FROM map_art_pending WHERE reported_at <= ?1').bind(now - PENDING_TTL_MS),
        database.prepare('DELETE FROM map_art_pending WHERE rowid NOT IN (SELECT rowid FROM map_art_pending ORDER BY reported_at DESC LIMIT ?1)')
            .bind(MAX_PENDING_PICTURES),
    ];
}

/**
 * Check a reported picture and store it: published from a trusted account, else pending
 * @param database - The history database
 * @param submission - The report, its account, the trusted accounts and the time
 * @returns `invalid` when the picture isn't one (not deflate, not 16,384 known indices, all transparent)
 */
export async function storeMapArt(database: D1Database, submission: MapArtSubmission): Promise<MapArtOutcome> {
    const { by, report, trusted, now } = submission;
    const deflated = fromBase64(report.map.colors);
    const indices = deflated && await inflateMapPicture(deflated);
    if (!indices || !isMapPicture(indices)) { return 'invalid'; }
    const hash = await mapPictureHash(indices);
    // A filled map is part 0 of 0: only a bundle has slots
    const row = [
        report.world, report.x, report.y, report.z, report.item.type, report.item.name,
        report.part ?? 0, hash, report.parts ?? 0, report.map.id, by, now,
    ];
    const isTrusted = trusted.has(by);
    await database.batch([
        database.prepare('INSERT INTO map_picture (hash, colors, first_seen) VALUES (?1, ?2, ?3) ON CONFLICT (hash) DO NOTHING')
            .bind(hash, report.map.colors, now),
        ...(isTrusted ? publish(database, report, row) : keepPending(database, row, now)),
        ...(trusted.size > 0 ? [...promote(database, trusted), ...tidy(database)] : []),
    ]);
    return isTrusted ? 'published' : 'pending';
}
