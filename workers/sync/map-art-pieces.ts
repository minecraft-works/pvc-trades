/**
 * Larger map art pictures the game mod reports (ADR-049, `POST /map-art/piece`):
 * maps a player saw side by side in item frames on one wall. Its maps come
 * first (`POST /map-art`, map-art-reports.ts); a piece only lays them out, so
 * every picture it names must be in the history database already. Known by
 * the SHA-256 of its layout, whoever sends it. Published from trusted
 * accounts; anyone else's waits as pending and can't change a published piece.
 *
 * @module workers/sync/map-art-pieces
 */

import { type MapArtPiece, mapArtPieceKeyText } from '../../src/sync/sync-protocol.js';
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
    const cells = JSON.stringify(piece.cells.map(cell => cell && [cell.hash, cell.rotation]));
    const { seen } = piece;
    // A trusted report publishes it; anyone else's only touches a piece that isn't published
    const upsert = database.prepare(`INSERT INTO map_piece (key, width, height, cells, name, world, x, y, z, account, reported_at, pending)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
        ON CONFLICT (key) DO UPDATE SET
            name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE map_piece.name END,
            world = excluded.world, x = excluded.x, y = excluded.y, z = excluded.z,
            account = excluded.account, reported_at = excluded.reported_at, pending = excluded.pending
        WHERE excluded.pending = 0 OR map_piece.pending = 1`)
        .bind(key, piece.width, piece.height, cells, piece.name, seen.world, seen.x, seen.y, seen.z, by, now, isTrusted ? 0 : 1);
    await database.batch([
        upsert,
        database.prepare('INSERT OR IGNORE INTO map_piece_cell (key, hash) SELECT ?1, value FROM json_each(?2)').bind(key, JSON.stringify(hashes)),
        ...(isTrusted ? [] : [
            database.prepare('DELETE FROM map_piece WHERE pending = 1 AND reported_at <= ?1').bind(now - PENDING_TTL_MS),
            database.prepare(`DELETE FROM map_piece WHERE pending = 1
                AND key NOT IN (SELECT key FROM map_piece WHERE pending = 1 ORDER BY reported_at DESC LIMIT ?1)`).bind(MAX_PENDING_PIECES),
        ]),
        ...(trusted.size > 0 ? [promotePieces(database, trusted)] : []),
        database.prepare('DELETE FROM map_piece_cell WHERE key NOT IN (SELECT key FROM map_piece)'),
        // Its top-left frame is a place it hangs
        ...placeStatements(database, [{ key, ...seen }], { by, isTrusted, now }),
        ...tidyPlaces(database, trusted, now),
    ]);
    return { status: isTrusted ? 'published' : 'pending' };
}
