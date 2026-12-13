/**
 * Colour signatures for the Map Art page's Similar order (ADR-049 section 14):
 * the hourly snapshot job signs every stored picture that has no signature
 * yet (new pictures, and all of them once after migration 0013). Reads only
 * those (a partial index), writes each by its hash.
 * @module scripts/history/map-signatures
 */

import { inflateMapPicture, isMapPicture } from '../../src/contracts/map-colors.js';
import { computeMapSignature, encodeMapSignature } from '../../src/map-art/map-art-signature.js';
import type { D1Client, D1Statement } from './d1-client.js';
import { D1_REQUEST } from './job-constants.js';

/** Pictures read per query (each a few kB of deflate) */
const PICTURES_PER_READ = 200;

/** Signatures written per statement, as JSON */
const SIGNATURES_PER_STATEMENT = 40;

/** Reads per run: a backlog larger than this is signed over the next runs */
const MAX_READS = 20;

/** What {@link signMapPictures} did */
export interface SignResult {
    /** Pictures signed */
    readonly signed: number;
    /** Stored colours that aren't a picture: marked, so they aren't read again */
    readonly invalid: number;
}

/**
 * Whether the history database has the signature column yet (migration 0013)
 * @param client - D1 client
 * @returns True once "Deploy Workers" applied it
 */
export async function canSignMapPictures(client: D1Client): Promise<boolean> {
    const rows = await client.query("SELECT 1 AS present FROM pragma_table_info('map_picture') WHERE name = 'signature'");
    return rows.length > 0;
}

/**
 * A stored picture's signature
 * @param colors - Base64 of the raw deflate of its indices
 * @returns Base64 of the signature, or '' when the colours aren't a picture
 */
async function signatureOf(colors: string): Promise<string> {
    const indices = await inflateMapPicture(Uint8Array.from(Buffer.from(colors, 'base64')));
    return indices && isMapPicture(indices) ? encodeMapSignature(computeMapSignature(indices)) : '';
}

/**
 * Sign stored pictures
 * @param rows - Rows of `map_picture` with `hash` and `colors`
 * @returns Each hash with its signature ('' for colours that aren't a picture)
 */
async function signRows(rows: readonly Record<string, unknown>[]): Promise<readonly [string, string][]> {
    const pairs: [string, string][] = [];
    for (const row of rows) {
        const [hash, colors] = [row['hash'], row['colors']];
        if (typeof hash === 'string') { pairs.push([hash, typeof colors === 'string' ? await signatureOf(colors) : '']); }
    }
    return pairs;
}

/**
 * Write signatures, each only to a picture still unsigned: safe to run twice
 * @param client - D1 client
 * @param pairs - Hashes with their signatures
 */
async function writeSignatures(client: D1Client, pairs: readonly (readonly [string, string])[]): Promise<void> {
    const statements: D1Statement[] = [];
    for (let start = 0; start < pairs.length; start += SIGNATURES_PER_STATEMENT) {
        statements.push({
            sql: `UPDATE map_picture SET signature = json_extract(s.value, '$[1]') FROM json_each(?1) s
                WHERE map_picture.hash = json_extract(s.value, '$[0]') AND map_picture.signature IS NULL`,
            parameters: [JSON.stringify(pairs.slice(start, start + SIGNATURES_PER_STATEMENT))],
        });
    }
    for (let start = 0; start < statements.length; start += D1_REQUEST.STATEMENTS_PER_BATCH) {
        await client.batch(statements.slice(start, start + D1_REQUEST.STATEMENTS_PER_BATCH));
    }
}

/**
 * Sign the pictures without a signature
 * @param client - D1 client
 * @param perRead - Pictures read per query
 * @returns How many were signed
 */
export async function signMapPictures(client: D1Client, perRead = PICTURES_PER_READ): Promise<SignResult> {
    let [signed, invalid] = [0, 0];
    let more = true;
    for (let read = 0; read < MAX_READS && more; read++) {
        const rows = await client.query('SELECT hash, colors FROM map_picture WHERE signature IS NULL LIMIT ?1', [perRead]);
        const pairs = await signRows(rows);
        await writeSignatures(client, pairs);
        invalid += pairs.filter(([, signature]) => signature === '').length;
        signed += pairs.length - pairs.filter(([, signature]) => signature === '').length;
        more = rows.length === perRead;
    }
    return { signed, invalid };
}
