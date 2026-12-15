/**
 * Map art fixtures for the history Worker's unit tests: published and
 * pending rows of the tables the map art index lists.
 * @module tests/helpers/map-art-fixtures
 */

import { deflateRawSync } from 'node:zlib';

import { MAP_PICTURE_BYTES } from '../../src/contracts/map-colors.js';
import type { D1Stub } from './d1-stub.js';

export const DAY_MS = 86_400_000;
/** The time the rows are reported at unless they say otherwise, ms since the epoch */
export const NOW_MS = 1_800_000_000_000;

export const A = 'a'.repeat(64);
export const B = 'b'.repeat(64);
export const C = 'c'.repeat(64);

/**
 * A time as the index gives it
 * @param ms - Time (ms since the epoch)
 * @returns The start of its UTC day, unix seconds
 */
export function day(ms: number): number {
    return Math.floor(ms / DAY_MS) * 86_400;
}

/**
 * A stored picture of one colour
 * @param index - Colour index of every pixel
 * @returns Base64 of the raw deflate
 */
export function colors(index: number): string {
    return deflateRawSync(new Uint8Array(MAP_PICTURE_BYTES).fill(index)).toString('base64');
}

/** A picture of a shop's item */
export interface ItemRow {
    readonly type?: string;
    readonly name?: string;
    readonly part?: number;
    readonly parts?: number;
    readonly hash: string;
    readonly reportedAt?: number;
    readonly pending?: boolean;
}

/**
 * A picture of the item of the shop at -56, 66, 55, published or pending
 * @param database - Database
 * @param row - The item, its slot, picture and time
 */
export function insertItemPicture(database: D1Stub, row: ItemRow): void {
    database.rows('INSERT OR IGNORE INTO map_picture (hash, colors, first_seen) VALUES (?, ?, ?)', row.hash, colors(5), NOW_MS);
    const table = row.pending ? 'map_art_pending' : 'map_art';
    database.rows(`INSERT INTO ${table} (world, x, y, z, type, name, part, hash, parts, map_id, account, reported_at)
        VALUES ('overworld', -56, 66, 55, ?, ?, ?, ?, ?, 1, 'acct', ?)`,
    row.type ?? 'FILLED_MAP', row.name ?? 'Sunset', row.part ?? 0, row.hash, row.parts ?? 0, row.reportedAt ?? NOW_MS);
}

/** A picture of the gallery */
export interface GalleryRow {
    readonly hash: string;
    readonly name: string;
    readonly seen?: readonly [number, number, number];
    readonly reportedAt?: number;
    readonly pending?: boolean;
}

/**
 * A picture in the gallery, published or pending
 * @param database - Database
 * @param row - The picture, its name, where it was seen and when
 */
export function addToGallery(database: D1Stub, row: GalleryRow): void {
    database.rows('INSERT OR IGNORE INTO map_picture (hash, colors, first_seen) VALUES (?, ?, ?)', row.hash, colors(5), NOW_MS);
    const [x, y, z] = row.seen ?? [0, 0, 0];
    database.rows(`INSERT INTO map_gallery (hash, name, world, x, y, z, map_id, account, reported_at, pending)
        VALUES (?, ?, ?, ?, ?, ?, 1, 'acct', ?, ?)`,
    row.hash, row.name, row.seen ? 'overworld' : '', x, y, z, row.reportedAt ?? NOW_MS, row.pending ? 1 : 0);
}

/**
 * Every kind of row the index reads, published and pending, at two shops and a third place
 * @param database - Database
 */
export function seedEverything(database: D1Stub): void {
    insertItemPicture(database, { hash: A, reportedAt: NOW_MS - 1000 });
    insertItemPicture(database, { hash: B });
    insertItemPicture(database, { type: 'BUNDLE', name: 'Garden', part: 1, parts: 3, hash: C });
    insertItemPicture(database, { hash: C, name: 'Hidden', pending: true });
    addToGallery(database, { hash: A, name: 'Chess', seen: [812, 70, -1204], reportedAt: NOW_MS - 5000 });
    addToGallery(database, { hash: B, name: '', reportedAt: NOW_MS - 2 * DAY_MS });
    addToGallery(database, { hash: C, name: 'Pending', pending: true });
    const piece = 'f'.repeat(64);
    database.rows(`INSERT INTO map_piece (key, width, height, cells, name, world, x, y, z, account, reported_at, pending) VALUES
        (?1, 2, 2, ?2, 'Wall', 'overworld', -55, 68, 52, 'acct', ?3, 0), (?4, 1, 1, ?5, 'Waiting', 'overworld', 0, 64, 0, 'acct', ?3, 1),
        (?6, 1, 1, 'not json', 'Broken', '', 0, 0, 0, 'acct', ?3, 0), (?7, 2, 1, ?5, 'Wrong size', 'the_nether', 1, 2, 3, 'acct', ?8, 0)`,
    piece, `[["${A}",0],null,["${B}",1],["${A}",3]]`, NOW_MS, 'e'.repeat(64), JSON.stringify([[B, 0]]), 'd'.repeat(64), '9'.repeat(64), NOW_MS - DAY_MS);
    database.rows(`INSERT INTO map_place (key, world, x, y, z, account, reported_at, pending) VALUES
        (?1, 'overworld', 10, 64, 0, 'acct', ?3, 0), (?1, 'the_nether', 3, 70, 1, 'acct', ?4, 0), (?1, 'overworld', 99, 64, 0, 'acct', ?4, 1),
        (?2, 'overworld', -55, 68, 52, 'acct', ?4, 0)`, A, piece, NOW_MS - DAY_MS, NOW_MS);
    database.rows(`INSERT INTO map_bundle (world, x, y, z, type, name, maps, account, reported_at, pending) VALUES
        ('overworld', -56, 66, 55, 'BUNDLE', 'Garden', 3, 'acct', ?1, 0), ('overworld', -56, 66, 55, 'RED_BUNDLE', 'Fish', 2, 'acct', ?1, 0),
        ('the_nether', 7, 8, 9, 'BUNDLE', 'Ocean', 1, 'acct', ?1, 0), ('the_nether', 7, 8, 9, 'BUNDLE', 'Reef', 2, 'acct', ?1, 0),
        ('overworld', 1, 1, 1, 'BUNDLE', 'Pending', 4, 'acct', ?1, 1)`, NOW_MS);
}

/** The entity tag of the index of {@link seedEverything}, from before the index was stored (ADR-055) */
export const EVERYTHING_ETAG = '"m1-6b2245f7259aed5e"';
