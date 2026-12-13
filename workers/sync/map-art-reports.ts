/**
 * Map art pictures the game mod reports (ADR-049, `POST /map-art`): checked
 * here and written to the history Worker's D1 database, which serves them
 * (`GET /map-art`, workers/history/routes/map-art.ts). Every picture goes into the
 * gallery (`map_gallery`); one linked to a shop's item also goes with that
 * item (`map_art`). D1 takes the writes one at a time, so no Durable Object
 * is needed. Pictures of the accounts in `TRUSTED_SHOP_REPORTERS` publish;
 * anyone else's wait as pending (as shop reports do, ADR-048) and publish
 * with the next report once trusted.
 *
 * @module workers/sync/map-art-reports
 */

import { isBundleType, type MapArtLink, mapArtLink, type MapArtReport } from '../../src/contracts/map-art-reports.js';
import { inflateMapPicture, isMapPicture, mapPictureHash } from '../../src/contracts/map-colors.js';
import type { D1Database, D1PreparedStatement } from '../history/d1.js';
import { placeStatements, tidyPlaces } from './map-art-places.js';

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

/** The rows of one shop item: through the primary key's index, so a tidy reads that item's rows only */
const ITEM = 'world = ?1 AND x = ?2 AND y = ?3 AND z = ?4 AND type = ?5 AND name = ?6';

/** The newest row of each slot of one item (the hash breaks ties) */
const NEWEST_PER_SLOT = `SELECT rowid FROM (SELECT rowid, row_number() OVER (PARTITION BY part ORDER BY reported_at DESC, hash DESC) AS r
    FROM map_art WHERE ${ITEM}) WHERE r = 1`;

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

/** A picture for the gallery */
interface GalleryPicture {
    readonly hash: string;
    readonly name: string;
    readonly seen: MapArtReport['seen'];
    readonly mapId: number;
    readonly by: string;
    readonly now: number;
    readonly isTrusted: boolean;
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
 * Publish one linked report: a bundle's slot keeps its newest picture and loses slots past its size
 * @param database - Database
 * @param link - The shop's item it shows
 * @param row - Its values, in {@link COLUMNS} order
 * @returns Statements
 */
function publish(database: D1Database, link: MapArtLink, row: readonly (string | number)[]): D1PreparedStatement[] {
    const upsert = database.prepare(`INSERT INTO map_art (${COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12) ${UPSERT}`).bind(...row);
    if (!isBundleType(link.type) || link.parts === undefined) { return [upsert]; }
    const item = [link.world, link.x, link.y, link.z, link.type, link.name] as const;
    return [
        upsert,
        database.prepare('DELETE FROM map_art WHERE world = ?1 AND x = ?2 AND y = ?3 AND z = ?4 AND type = ?5 AND name = ?6 AND part >= ?7').bind(...item, link.parts),
        database.prepare('UPDATE map_art SET parts = ?7 WHERE world = ?1 AND x = ?2 AND y = ?3 AND z = ?4 AND type = ?5 AND name = ?6').bind(...item, link.parts),
    ];
}

/**
 * Publish the pending pictures of trusted accounts, linked and in the gallery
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
        database.prepare('UPDATE map_gallery SET pending = 0 WHERE pending = 1 AND account IN (SELECT value FROM json_each(?1))').bind(accounts),
    ];
}

/**
 * Put a picture in the gallery. A trusted account's publishes it (and keeps an
 * earlier name or place when this report has none); anyone else's only
 * changes a picture that isn't published yet, so it can't rename or move a published one
 * @param database - Database
 * @param picture - The picture, its name and where it was seen, who sent it and when
 * @returns Statements
 */
function addToGallery(database: D1Database, picture: GalleryPicture): D1PreparedStatement[] {
    const { hash, name, seen, mapId, by, now, isTrusted } = picture;
    const values = [hash, name, seen?.world ?? '', seen?.x ?? 0, seen?.y ?? 0, seen?.z ?? 0, mapId, by, now, isTrusted ? 0 : 1] as const;
    const upsert = database.prepare(`INSERT INTO map_gallery (hash, name, world, x, y, z, map_id, account, reported_at, pending)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
        ON CONFLICT (hash) DO UPDATE SET
            name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE map_gallery.name END,
            world = CASE WHEN excluded.world <> '' THEN excluded.world ELSE map_gallery.world END,
            x = CASE WHEN excluded.world <> '' THEN excluded.x ELSE map_gallery.x END,
            y = CASE WHEN excluded.world <> '' THEN excluded.y ELSE map_gallery.y END,
            z = CASE WHEN excluded.world <> '' THEN excluded.z ELSE map_gallery.z END,
            map_id = excluded.map_id, account = excluded.account, reported_at = excluded.reported_at, pending = excluded.pending
        WHERE excluded.pending = 0 OR map_gallery.pending = 1`).bind(...values);
    if (isTrusted) { return [upsert]; }
    return [
        upsert,
        database.prepare('DELETE FROM map_gallery WHERE pending = 1 AND reported_at <= ?1').bind(now - PENDING_TTL_MS),
        database.prepare(`DELETE FROM map_gallery WHERE pending = 1
            AND hash NOT IN (SELECT hash FROM map_gallery WHERE pending = 1 ORDER BY reported_at DESC LIMIT ?1)`).bind(MAX_PENDING_PICTURES),
    ];
}

/**
 * Keep what the item a picture was linked to may hold: a bundle's slot its
 * newest picture, a filled map's name its newest {@link MAX_PICTURES_PER_NAME}.
 * Only that item's rows are read (ADR-049 section 12: tidying every item on
 * every report read most of the day's free rows)
 * @param database - Database
 * @param link - The item, if the picture is linked to one
 * @returns Statements
 */
function tidy(database: D1Database, link: MapArtLink | undefined): D1PreparedStatement[] {
    if (!link) { return []; }
    const item = [link.world, link.x, link.y, link.z, link.type, link.name] as const;
    return [isBundleType(link.type)
        ? database.prepare(`DELETE FROM map_art WHERE ${ITEM} AND rowid NOT IN (${NEWEST_PER_SLOT})`).bind(...item)
        : database.prepare(`DELETE FROM map_art WHERE ${ITEM} AND rowid NOT IN
            (SELECT rowid FROM map_art WHERE ${ITEM} ORDER BY reported_at DESC, hash DESC LIMIT ?7)`).bind(...item, MAX_PICTURES_PER_NAME)];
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
 * Store a linked picture with its shop's item: published from a trusted account, else pending
 * @param database - Database
 * @param picture - The picture, its link, who sent it and when
 * @returns Statements; none for a picture without a link
 */
function linkStatements(database: D1Database, picture: GalleryPicture & { readonly link: MapArtLink | undefined }): D1PreparedStatement[] {
    const { link, hash, mapId, by, now, isTrusted } = picture;
    if (!link) { return []; }
    // A filled map is part 0 of 0: only a bundle has slots
    const row = [link.world, link.x, link.y, link.z, link.type, link.name, link.part ?? 0, hash, link.parts ?? 0, mapId, by, now];
    return isTrusted ? publish(database, link, row) : keepPending(database, row, now);
}

/**
 * Check a reported picture and store it: in the gallery, and with the shop's
 * item when it is linked; published from a trusted account, else pending
 * @param database - The history database
 * @param submission - The report, its account, the trusted accounts and the time
 * @returns `invalid` when the picture isn't one (not deflate, not 16,384 known indices, all transparent)
 */
export async function storeMapArt(database: D1Database, submission: MapArtSubmission): Promise<MapArtOutcome> {
    const { by, report, trusted, now } = submission;
    const deflated = fromBase64(report.map.colors);
    const indices = deflated && await inflateMapPicture(deflated);
    if (!indices || !isMapPicture(indices)) { return 'invalid'; }
    const link = mapArtLink(report);
    const isTrusted = trusted.has(by);
    // A picture sent without its own name is called what the filled map it is sold as is called
    const linkedName = link?.type === 'FILLED_MAP' ? link.name : '';
    const picture = { by, now, isTrusted, hash: await mapPictureHash(indices), name: report.name || linkedName, seen: report.seen, mapId: report.map.id };
    // Only an item frame is a place others can see it too
    const places = report.seen?.kind === 'frame' ? [{ key: picture.hash, ...report.seen }] : [];
    await database.batch([
        database.prepare('INSERT INTO map_picture (hash, colors, first_seen) VALUES (?1, ?2, ?3) ON CONFLICT (hash) DO NOTHING')
            .bind(picture.hash, report.map.colors, now),
        ...addToGallery(database, picture),
        ...linkStatements(database, { ...picture, link }),
        ...placeStatements(database, places, { by, isTrusted, now }),
        ...(trusted.size > 0 ? promote(database, trusted) : []),
        ...(isTrusted ? tidy(database, link) : []),
        ...tidyPlaces(database, trusted, { now, keys: places.map(place => place.key) }),
    ]);
    return isTrusted ? 'published' : 'pending';
}
