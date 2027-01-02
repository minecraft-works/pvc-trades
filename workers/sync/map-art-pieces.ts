/**
 * Larger map art pictures the game mod reports (ADR-049, `POST /map-art/piece`):
 * maps a player saw side by side in item frames on one wall. Its maps come
 * first (`POST /map-art`, map-art-reports.ts); a piece only lays them out, so
 * every picture it names must be in the history database already. Known by
 * the SHA-256 of its layout, whoever sends it. Published from trusted
 * accounts; anyone else's waits as pending and can't change a published piece.
 * A piece laid out by hand on the website (`by_hand`) owns its maps while it
 * is shown: a mod's report keeps its name, and a mod's other layout with any
 * of its maps isn't published (its frame becomes a place of the hand-made one).
 *
 * @module workers/sync/map-art-pieces
 */

import { mapArtPieceKeyText } from '../../src/contracts/map-art-piece-key.js';
import type { MapArtPiece } from '../../src/contracts/map-art-reports.js';
import type { D1Database, D1PreparedStatement } from '../history/d1.js';
import { placeStatements, tidyPlaces } from './map-art-places.js';

/** Most pending pieces kept; the newest stay */
const MAX_PENDING_PIECES = 200;

/** A pending piece is dropped after this long */
const PENDING_TTL_MS = 30 * 24 * 3_600_000;

/** What a piece came to: stored, or the pictures it names that weren't sent yet */
export type PieceOutcome =
    | { readonly status: 'published' | 'pending' }
    | { readonly status: 'missing'; readonly missing: readonly string[] };

/** A piece and who sent it */
export interface PieceSubmission {
    readonly by: string;
    /** The piece, validated against `MapArtPieceSchema` */
    readonly piece: MapArtPiece;
    /** Arranged by hand in a trusted account's browser: it brings back a piece that was removed */
    readonly byHand?: boolean;
    readonly trusted: ReadonlySet<string>;
    /** Current time (ms since the epoch) */
    readonly now: number;
}

/**
 * The key of a layout
 * @param piece - The piece
 * @returns SHA-256 of its key text, lowercase hex
 */
async function pieceKey(piece: MapArtPiece): Promise<string> {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(mapArtPieceKeyText(piece))));
    return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The pictures a piece names that the database doesn't have
 * @param database - Database
 * @param hashes - The piece's pictures
 * @returns Those missing
 */
async function missingPictures(database: D1Database, hashes: readonly string[]): Promise<readonly string[]> {
    const { results } = await database.prepare('SELECT hash FROM map_picture WHERE hash IN (SELECT value FROM json_each(?1))')
        .bind(JSON.stringify(hashes)).all();
    const known = new Set(results.map(row => row['hash']));
    return hashes.filter(hash => !known.has(hash));
}

/**
 * The shown piece laid out by hand that has any of these maps, other than this one
 * @param database - Database
 * @param key - The piece reported
 * @param hashes - Its pictures
 * @returns Its key, or undefined
 */
async function handMadeOwner(database: D1Database, key: string, hashes: readonly string[]): Promise<string | undefined> {
    const { results } = await database.prepare(`SELECT p.key FROM map_piece_cell c JOIN map_piece p ON p.key = c.key
        WHERE p.by_hand = 1 AND p.pending = 0 AND p.key <> ?1 AND c.hash IN (SELECT value FROM json_each(?2))
        ORDER BY p.reported_at DESC LIMIT 1`).bind(key, JSON.stringify(hashes)).all();
    const owner = results[0]?.['key'];
    return typeof owner === 'string' ? owner : undefined;
}

/**
 * Carry over published places from any shown piece that a layout saved by hand is replacing
 * @param database - Database
 * @param key - The piece saved by hand
 * @param hashes - Its pictures
 * @returns Statement
 */
function copyOverlappingPlaces(database: D1Database, key: string, hashes: readonly string[]): D1PreparedStatement {
    return database.prepare(`INSERT OR IGNORE INTO map_place (key, world, x, y, z, account, reported_at, pending)
        SELECT ?1, mp.world, mp.x, mp.y, mp.z, mp.account, mp.reported_at, 0
        FROM map_place mp JOIN map_piece p ON p.key = mp.key
        WHERE mp.pending = 0 AND p.pending = 0 AND p.key <> ?1
            AND p.key IN (SELECT key FROM map_piece_cell WHERE hash IN (SELECT value FROM json_each(?2)))`).bind(key, JSON.stringify(hashes));
}

/**
 * Take every other shown piece with any of these maps off the website: a layout saved by hand replaces them
 * @param database - Database
 * @param key - The piece saved by hand
 * @param hashes - Its pictures
 * @returns Statement
 */
function replaceOverlapping(database: D1Database, key: string, hashes: readonly string[]): D1PreparedStatement {
    return database.prepare(`UPDATE map_piece SET pending = 2 WHERE pending = 0 AND key <> ?1
        AND key IN (SELECT key FROM map_piece_cell WHERE hash IN (SELECT value FROM json_each(?2)))`).bind(key, JSON.stringify(hashes));
}

/**
 * Publish the pending pieces of trusted accounts
 * @param database - Database
 * @param trusted - Trusted accounts
 * @returns Statement
 */
function promotePieces(database: D1Database, trusted: ReadonlySet<string>): D1PreparedStatement {
    return database.prepare('UPDATE map_piece SET pending = 0 WHERE pending = 1 AND account IN (SELECT value FROM json_each(?1))')
        .bind(JSON.stringify([...trusted]));
}

/**
 * Have the next `GET /map-art` rebuild the stored index whenever it last did (ADR-055 section 3): a trusted
 * player's own edit on the website (a layout saved by hand, a piece removed) shows when they reload the page;
 * the mod's reports only mark it, and wait for the next rebuild
 * @param database - Database
 * @returns Statement
 */
function rebuildIndexNow(database: D1Database): D1PreparedStatement {
    return database.prepare('UPDATE map_art_index SET dirty = 1, built_at = 0 WHERE id = 1');
}

/**
 * Write a piece: a trusted report publishes it; anyone else's only touches a piece
 * that isn't published. A piece a trusted account removed (pending 2) stays removed
 * when a mod reports it again; a layout saved by hand brings it back
 * @param database - The history database
 * @param submission - The piece, its account and the time
 * @param context - Its key, and whether its account is trusted
 * @param context.key - The piece's key
 * @param context.isTrusted - Whether its account is trusted
 * @returns The statement
 */
function upsertPiece(database: D1Database, submission: PieceSubmission, context: { readonly key: string; readonly isTrusted: boolean }): D1PreparedStatement {
    const { by, piece, now } = submission;
    const cells = JSON.stringify(piece.cells.map(cell => cell && [cell.hash, cell.rotation]));
    const place = piece.seen ?? { world: '', x: 0, y: 0, z: 0 };
    const byHand = submission.byHand === true;
    const revives = byHand ? '' : 'map_piece.pending <> 2 AND';
    // A mod's report of a layout made by hand only adds where it hangs: the name and account stay
    return database.prepare(`INSERT INTO map_piece (key, width, height, cells, name, world, x, y, z, account, reported_at, pending, by_hand)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
        ON CONFLICT (key) DO UPDATE SET
            name = CASE WHEN excluded.name <> '' AND (excluded.by_hand = 1 OR map_piece.by_hand = 0) THEN excluded.name ELSE map_piece.name END,
            world = CASE WHEN excluded.world <> '' THEN excluded.world ELSE map_piece.world END,
            x = CASE WHEN excluded.world <> '' THEN excluded.x ELSE map_piece.x END,
            y = CASE WHEN excluded.world <> '' THEN excluded.y ELSE map_piece.y END,
            z = CASE WHEN excluded.world <> '' THEN excluded.z ELSE map_piece.z END,
            account = CASE WHEN excluded.by_hand = 1 OR map_piece.by_hand = 0 THEN excluded.account ELSE map_piece.account END,
            reported_at = excluded.reported_at, pending = excluded.pending, by_hand = max(map_piece.by_hand, excluded.by_hand)
        WHERE ${revives} (excluded.pending = 0 OR map_piece.pending = 1)`)
        .bind(context.key, piece.width, piece.height, cells, piece.name, place.world, place.x, place.y, place.z, by, now, context.isTrusted ? 0 : 1, byHand ? 1 : 0);
}

/**
 * Drop expired pending pieces and keep the newest {@link MAX_PENDING_PIECES}
 * @param database - Database
 * @param now - Current time (ms since the epoch)
 * @returns Statements
 */
function trimPending(database: D1Database, now: number): D1PreparedStatement[] {
    return [
        database.prepare('DELETE FROM map_piece WHERE pending = 1 AND reported_at <= ?1').bind(now - PENDING_TTL_MS),
        database.prepare(`DELETE FROM map_piece WHERE pending = 1
            AND key NOT IN (SELECT key FROM map_piece WHERE pending = 1 ORDER BY reported_at DESC LIMIT ?1)`).bind(MAX_PENDING_PIECES),
        // Only the deletions above leave cells without a piece (the daily retention catches any other); it reads every cell
        database.prepare('DELETE FROM map_piece_cell WHERE key NOT IN (SELECT key FROM map_piece)'),
    ];
}

/**
 * Check a reported piece and store it: published from a trusted account, else pending
 * @param database - The history database
 * @param submission - The piece, its account, the trusted accounts and the time
 * @returns Its outcome; `missing` names the pictures to send first
 */
export async function storeMapArtPiece(database: D1Database, submission: PieceSubmission): Promise<PieceOutcome> {
    const { by, piece, trusted, now } = submission;
    const hashes = [...new Set(piece.cells.flatMap(cell => (cell ? [cell.hash] : [])))];
    const missing = await missingPictures(database, hashes);
    if (missing.length > 0) { return { status: 'missing', missing }; }
    const key = await pieceKey(piece);
    const isTrusted = trusted.has(by);
    const status = isTrusted ? 'published' : 'pending';
    const { seen } = piece;
    const byHand = submission.byHand === true;
    const owner = byHand ? undefined : await handMadeOwner(database, key, hashes);
    if (owner !== undefined) {
        // Its maps are in a picture laid out by hand: not shown, but the frame is a place of that picture
        if (seen) { await database.batch(placeStatements(database, [{ key: owner, ...seen }], { by, isTrusted, now })); }
        return { status };
    }
    const upsert = upsertPiece(database, submission, { key, isTrusted });
    // A layout saved by hand carries over the places of replaced pieces, replaces them, and shows at the next GET
    const byHandStatements = byHand ? [copyOverlappingPlaces(database, key, hashes), replaceOverlapping(database, key, hashes), rebuildIndexNow(database)] : [];
    await database.batch([
        ...byHandStatements,
        upsert,
        database.prepare('INSERT OR IGNORE INTO map_piece_cell (key, hash) SELECT ?1, value FROM json_each(?2)').bind(key, JSON.stringify(hashes)),
        ...(isTrusted ? [] : trimPending(database, now)),
        ...(trusted.size > 0 ? [promotePieces(database, trusted)] : []),
        // Its top-left frame is a place it hangs; a layout arranged by hand may have none
        ...placeStatements(database, seen ? [{ key, ...seen }] : [], { by, isTrusted, now }),
        ...tidyPlaces(database, trusted, { now, keys: seen || byHand ? [key] : [] }),
    ]);
    return { status };
}

/** A piece a trusted account takes off the website */
export interface PieceRemoval {
    readonly key: string;
    readonly by: string;
    /** Current time (ms since the epoch) */
    readonly now: number;
}

/**
 * Take a piece off the website for good: it is kept as removed (pending 2), so a mod
 * reporting the same wall again doesn't publish it; its maps stay in the gallery
 * @param database - The history database
 * @param removal - Its key, who removed it and when
 * @returns Whether the database had it
 */
export async function hideMapArtPiece(database: D1Database, removal: PieceRemoval): Promise<boolean> {
    const { results } = await database.prepare('UPDATE map_piece SET pending = 2, account = ?2, reported_at = ?3 WHERE key = ?1 RETURNING key')
        .bind(removal.key, removal.by, removal.now).all();
    if (results.length === 0) { return false; }
    await rebuildIndexNow(database).run();
    return true;
}