/**
 * Near copies of map art for the Map Art page's stacks (ADR-049 section 17):
 * after signing, the hourly snapshot job compares each picture not compared
 * yet, pixel by pixel, with the 40 pictures most like it by colour signature
 * (the shortlist found every near copy on the server's pictures), and keeps
 * the pairs up to 5 % apart in `map_twin`. An hour without new pictures reads
 * one row; one with new pictures reads every signature once, plus the
 * colours of their shortlists.
 * @module scripts/history/map-twins
 */

import { inflateMapPicture, isMapPicture } from '../../src/contracts/map-colors.js';
import { decodeMapSignature, type MapSignature } from '../../src/map-art/map-art-signature.js';
import { nearestPhotos, type PhotoColors, photoColors } from '../../src/map-art/map-art-similarity.js';
import { type MapPixels, type TwinPair, twinPairs, TWINS } from '../../src/map-art/map-art-twins.js';
import type { D1Client, D1Statement } from './d1-client.js';
import { D1_REQUEST } from './job-constants.js';

/** Pictures compared per run: every one not compared yet (all of them once after migration 0017, ~10 s), a bound for a runaway backlog */
const PICTURES_PER_RUN = 10_000;

/** Pictures whose colours one query reads */
const COLOURS_PER_READ = 100;

/** Pairs or hashes written per statement, as JSON */
const ROWS_PER_STATEMENT = 200;

/** What {@link twinMapPictures} did */
export interface TwinResult {
    /** Pictures compared with the others */
    readonly compared: number;
    /** Pairs of near copies found */
    readonly pairs: number;
}

/**
 * Whether the history database has the near copies yet (migration 0017)
 * @param client - D1 client
 * @returns True once "Deploy Workers" applied it
 */
export async function canTwinMapPictures(client: D1Client): Promise<boolean> {
    const rows = await client.query("SELECT 1 AS present FROM pragma_table_info('map_picture') WHERE name = 'twinned'");
    return rows.length > 0;
}

/**
 * Every signed picture's colours, as a photo of one map
 * @param client - D1 client
 * @returns Their hashes and colours, in one order
 */
async function readColours(client: D1Client): Promise<{ readonly hashes: readonly string[]; readonly colors: readonly PhotoColors[] }> {
    const rows = await client.query("SELECT hash, signature FROM map_picture WHERE signature <> ''");
    const signatures = new Map<string, MapSignature>();
    for (const row of rows) {
        const [hash, text] = [row['hash'], row['signature']];
        const signature = typeof text === 'string' ? decodeMapSignature(text) : undefined;
        if (typeof hash === 'string' && signature) { signatures.set(hash, signature); }
    }
    const entries = [...signatures.keys()].flatMap((hash) => {
        const colors = photoColors({ hash, name: '', places: [], at: 0, first: 0, sales: [] }, signatures);
        return colors ? [{ hash, colors }] : [];
    });
    return { hashes: entries.map(({ hash }) => hash), colors: entries.map(({ colors }) => colors) };
}

/**
 * Pictures' colour indices
 * @param client - D1 client
 * @param hashes - Their hashes
 * @returns The pictures that are pictures, by hash
 */
async function readPixels(client: D1Client, hashes: readonly string[]): Promise<ReadonlyMap<string, Uint8Array>> {
    const pixels = new Map<string, Uint8Array>();
    for (let start = 0; start < hashes.length; start += COLOURS_PER_READ) {
        const rows = await client.query('SELECT hash, colors FROM map_picture WHERE hash IN (SELECT value FROM json_each(?1))',
            [JSON.stringify(hashes.slice(start, start + COLOURS_PER_READ))]);
        for (const row of rows) {
            const [hash, colors] = [row['hash'], row['colors']];
            if (typeof hash !== 'string' || typeof colors !== 'string') { continue; }
            const indices = await inflateMapPicture(Uint8Array.from(Buffer.from(colors, 'base64')));
            if (indices && isMapPicture(indices)) { pixels.set(hash, indices); }
        }
    }
    return pixels;
}

/**
 * Write the pairs, then mark the pictures compared: a run that fails between them compares them again
 * @param client - D1 client
 * @param pairs - The near copies
 * @param compared - The pictures compared
 */
async function writeTwins(client: D1Client, pairs: readonly TwinPair[], compared: readonly string[]): Promise<void> {
    const statements: D1Statement[] = [];
    for (let start = 0; start < pairs.length; start += ROWS_PER_STATEMENT) {
        statements.push({
            sql: `INSERT INTO map_twin (a, b, pixels) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]')
                FROM json_each(?1) WHERE true ON CONFLICT (a, b) DO UPDATE SET pixels = excluded.pixels`,
            parameters: [JSON.stringify(pairs.slice(start, start + ROWS_PER_STATEMENT))],
        });
    }
    for (let start = 0; start < compared.length; start += ROWS_PER_STATEMENT) {
        statements.push({ sql: 'UPDATE map_picture SET twinned = 1 WHERE hash IN (SELECT value FROM json_each(?1))', parameters: [JSON.stringify(compared.slice(start, start + ROWS_PER_STATEMENT))] });
    }
    for (let start = 0; start < statements.length; start += D1_REQUEST.STATEMENTS_PER_BATCH) {
        await client.batch(statements.slice(start, start + D1_REQUEST.STATEMENTS_PER_BATCH));
    }
}

/**
 * Find the near copies of the signed pictures not compared yet
 * @param client - D1 client
 * @param perRun - Pictures compared at most
 * @returns How many were compared, and the pairs found
 */
export async function twinMapPictures(client: D1Client, perRun = PICTURES_PER_RUN): Promise<TwinResult> {
    const unchecked = await client.query('SELECT hash FROM map_picture WHERE twinned IS NULL AND signature IS NOT NULL LIMIT ?1', [perRun]);
    const fresh = unchecked.flatMap(row => (typeof row['hash'] === 'string' ? [row['hash']] : []));
    if (fresh.length === 0) { return { compared: 0, pairs: 0 }; }
    const { hashes, colors } = await readColours(client);
    const place = new Map(hashes.map((hash, at) => [hash, at]));
    const nearest = nearestPhotos(colors);
    const shortlists = new Map(fresh.flatMap((hash) => {
        const own = colors[place.get(hash) ?? -1];
        // A picture without colours (not a picture) has no near copies
        return own ? [[hash, nearest(own, TWINS.SHORTLIST + 1).flatMap(at => hashes[at] ?? [])] as const] : [];
    }));
    const pixels = await readPixels(client, [...new Set([...shortlists].flatMap(([hash, list]) => [hash, ...list]))]);
    const found = new Map<string, TwinPair>();
    for (const [hash, list] of shortlists) {
        const indices = pixels.get(hash);
        if (!indices) { continue; }
        const others = list.flatMap((other): MapPixels[] => { const map = pixels.get(other); return map ? [{ hash: other, indices: map }] : []; });
        for (const pair of twinPairs({ hash, indices }, others)) { found.set(`${pair[0]},${pair[1]}`, pair); }
    }
    await writeTwins(client, [...found.values()], fresh);
    return { compared: fresh.length, pairs: found.size };
}
