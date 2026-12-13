/**
 * Bundles of map art the game mod saw in a listed shop's trade window (ADR-049
 * section 13, `POST /map-art/bundles`): how many filled maps each holds,
 * written to the history Worker's D1 database, whose index serves a bundle
 * nobody sent pictures of as empty slots. Bundles of the accounts in
 * `TRUSTED_SHOP_REPORTERS` publish; anyone else's wait as pending and
 * publish with a trusted account's next report.
 *
 * @module workers/sync/map-art-bundles
 */

import type { MapArtBundles } from '../../src/contracts/map-art-reports.js';
import type { D1Database, D1PreparedStatement } from '../history/d1.js';

/** Most pending bundles kept; the newest stay */
const MAX_PENDING_BUNDLES = 500;

/** A pending bundle is dropped after this long */
const PENDING_TTL_MS = 30 * 24 * 3_600_000;

/** A report of bundles and who sent it */
export interface MapArtBundlesSubmission {
    /** The reporting account */
    readonly by: string;
    /** The report, validated against `MapArtBundlesSchema` */
    readonly report: MapArtBundles;
    /** Accounts whose reports publish */
    readonly trusted: ReadonlySet<string>;
    /** Current time (ms since the epoch) */
    readonly now: number;
}

/**
 * Store a shop's bundles of map art: a trusted account's publish, and its
 * bundles' pictures keep only the slots the bundle has now; anyone else's
 * only change a bundle that isn't published yet
 * @param database - The history database
 * @param submission - The report, its account, the trusted accounts and the time
 * @returns Whether it published or waits
 */
export async function storeMapArtBundles(database: D1Database, submission: MapArtBundlesSubmission): Promise<'published' | 'pending'> {
    const { by, report, trusted, now } = submission;
    const isTrusted = trusted.has(by);
    const place = [report.world, report.x, report.y, report.z] as const;
    const bundles = report.bundles.flatMap(({ type, name, maps }): D1PreparedStatement[] => {
        const item = [...place, type, name, maps] as const;
        const upsert = database.prepare(`INSERT INTO map_bundle (world, x, y, z, type, name, maps, account, reported_at, pending)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
            ON CONFLICT (world, x, y, z, type, name) DO UPDATE SET
                maps = excluded.maps, account = excluded.account, reported_at = excluded.reported_at, pending = excluded.pending
            WHERE excluded.pending = 0 OR map_bundle.pending = 1`).bind(...item, by, now, isTrusted ? 0 : 1);
        if (!isTrusted) { return [upsert]; }
        return [
            upsert,
            database.prepare('DELETE FROM map_art WHERE world = ?1 AND x = ?2 AND y = ?3 AND z = ?4 AND type = ?5 AND name = ?6 AND part >= ?7').bind(...item),
            database.prepare('UPDATE map_art SET parts = ?7 WHERE world = ?1 AND x = ?2 AND y = ?3 AND z = ?4 AND type = ?5 AND name = ?6 AND parts <> ?7').bind(...item),
        ];
    });
    const tidy = isTrusted
        ? [database.prepare('UPDATE map_bundle SET pending = 0 WHERE pending = 1 AND account IN (SELECT value FROM json_each(?1))').bind(JSON.stringify([...trusted]))]
        : [
            database.prepare('DELETE FROM map_bundle WHERE pending = 1 AND reported_at <= ?1').bind(now - PENDING_TTL_MS),
            database.prepare(`DELETE FROM map_bundle WHERE pending = 1 AND rowid NOT IN
                (SELECT rowid FROM map_bundle WHERE pending = 1 ORDER BY reported_at DESC LIMIT ?1)`).bind(MAX_PENDING_BUNDLES),
        ];
    await database.batch([...bundles, ...tidy]);
    return isTrusted ? 'published' : 'pending';
}
