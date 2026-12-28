/**
 * Collectables the game mod sees (ADR-057 section 6): the server's own items
 * in a player's inventory, chests, trade windows, item frames and item
 * displays, kept in the history Worker's D1 database (`collectable`,
 * `collectable_place`), which lists them in `GET /collectables`. The server
 * checks each item with the page's rules (`serverItemReasons`) and leaves out
 * the others. Reports of the accounts in `TRUSTED_SHOP_REPORTERS` publish;
 * anyone else's wait as pending, can't change a published item and publish
 * once their account is trusted.
 *
 * @module workers/sync/collectables
 */

import type { CollectablesReport, ReportedCollectable } from '../../src/contracts/collectables.js';
import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import { serverItemReasons } from '../../src/contracts/server-items.js';
import type { D1Database, D1PreparedStatement } from '../history/d1.js';
import { sha256Hex } from './crypto.js';

/** Most pending collectables and places kept, each; the newest stay */
const MAX_PENDING = 1000;

/** A pending collectable or place is dropped after this long */
const PENDING_TTL_MS = 30 * 24 * 3_600_000;

/** A report, who sent it and when */
export interface CollectablesSubmission {
    readonly report: CollectablesReport;
    readonly by: string;
    readonly trusted: ReadonlySet<string>;
    /** Current time (ms since the epoch) */
    readonly now: number;
}

/** What storing a report came to: none of its items being the server's is invalid */
export type CollectablesOutcome = 'published' | 'pending' | 'invalid';

/**
 * The identity of an item: its type, name, lore, enchantments (in id order),
 * and custom potion effects when it has any (leaving existing keys unchanged)
 * @param item - The item
 * @returns SHA-256, lowercase hex
 */
export function collectableKey(item: ReportedCollectable): Promise<string> {
    const enchant = Object.entries(item.enchant).toSorted(([a], [b]) => a.localeCompare(b));
    if (item.effects.length === 0) {
        return sha256Hex(JSON.stringify([item.type, item.name, item.lore, enchant]));
    }
    const effects = item.effects.toSorted((a, b) => a.id.localeCompare(b.id) || a.amplifier - b.amplifier || a.duration - b.duration);
    return sha256Hex(JSON.stringify([item.type, item.name, item.lore, enchant, effects]));
}

/** An item to store with its key */
interface Keyed { readonly key: string; readonly item: ReportedCollectable }

/** Who reported an item, whether the account is trusted, and when */
interface Reporter { readonly by: string; readonly isTrusted: boolean; readonly now: number }

/**
 * Store an item: a new one, or a newer sighting. A pending report leaves a published item alone
 * @param database - Database
 * @param keyed - The item and its key
 * @param reporter - Who reported it, whether trusted, and when
 * @returns Statement
 */
function itemStatement(database: D1Database, keyed: Keyed, reporter: Reporter): D1PreparedStatement {
    const { key, item } = keyed;
    const { by, isTrusted, now } = reporter;
    return database.prepare(`INSERT INTO collectable (key, type, name, lore, enchant, effects, color, account, first_at, last_at, pending)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9, ?10)
        ON CONFLICT (key) DO UPDATE SET
            color = CASE WHEN excluded.color >= 0 THEN excluded.color ELSE collectable.color END,
            account = excluded.account, last_at = excluded.last_at, pending = excluded.pending
        WHERE excluded.pending = 0 OR collectable.pending = 1`)
        .bind(key, item.type, item.name, JSON.stringify(item.lore), JSON.stringify(item.enchant), JSON.stringify(item.effects), item.color ?? -1, by, now, isTrusted ? 0 : 1);
}

/**
 * Store where a hung item was seen. A trusted place publishes and replaces the
 * places within `PLACE_NEAR_BLOCKS` of it; anyone else's waits
 * @param database - Database
 * @param keyed - The item and its key
 * @param reporter - Who reported it, whether trusted, and when
 * @returns Statements; none for an item not hung
 */
function placeStatements(database: D1Database, keyed: Keyed, reporter: Reporter): D1PreparedStatement[] {
    const { key, item } = keyed;
    if (!item.seen) { return []; }
    const { x, y, z, world } = item.seen;
    const { by, isTrusted, now } = reporter;
    const insert = database.prepare(`INSERT INTO collectable_place (key, world, x, y, z, account, reported_at, pending)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
        ON CONFLICT (key, world, x, y, z) DO ${isTrusted ? 'UPDATE SET account = excluded.account, reported_at = excluded.reported_at, pending = 0' : 'NOTHING'}`)
        .bind(key, world, x, y, z, by, now, isTrusted ? 0 : 1);
    if (!isTrusted) { return [insert]; }
    return [
        database.prepare(`DELETE FROM collectable_place WHERE key = ?1 AND world = ?2 AND abs(x - ?3) <= ?6 AND abs(y - ?4) <= ?6 AND abs(z - ?5) <= ?6
            AND NOT (x = ?3 AND y = ?4 AND z = ?5)`).bind(key, world, x, y, z, SYNC_LIMITS.PLACE_NEAR_BLOCKS),
        insert,
    ];
}

/**
 * Publish the pending reports of trusted accounts, keep each reported item's
 * newest published places, and drop pending ones past their time or count
 * @param database - Database
 * @param trusted - Trusted accounts
 * @param context - The time and the keys just reported
 * @param context.now - Current time (ms since the epoch)
 * @param context.keys - The items just reported
 * @returns Statements
 */
function tidy(database: D1Database, trusted: ReadonlySet<string>, context: { readonly now: number; readonly keys: readonly string[] }): D1PreparedStatement[] {
    const accounts = JSON.stringify([...trusted]);
    return [
        ...(trusted.size > 0
            ? ['collectable', 'collectable_place'].map(table => database.prepare(`UPDATE ${table} SET pending = 0
                WHERE pending = 1 AND account IN (SELECT value FROM json_each(?1))`).bind(accounts))
            : []),
        ...[...new Set(context.keys)].map(key => database.prepare(`DELETE FROM collectable_place WHERE key = ?1 AND +pending = 0 AND rowid NOT IN (
            SELECT rowid FROM collectable_place WHERE key = ?1 AND +pending = 0 ORDER BY reported_at DESC, rowid DESC LIMIT ?2)`)
            .bind(key, SYNC_LIMITS.MAX_PLACES_PER_COLLECTABLE)),
        ...[['collectable', 'last_at'], ['collectable_place', 'reported_at']].flatMap(([table, at]) => [
            database.prepare(`DELETE FROM ${table} WHERE pending = 1 AND ${at} <= ?1`).bind(context.now - PENDING_TTL_MS),
            database.prepare(`DELETE FROM ${table} WHERE pending = 1 AND rowid NOT IN (SELECT rowid FROM ${table} WHERE pending = 1 ORDER BY ${at} DESC LIMIT ?1)`)
                .bind(MAX_PENDING),
        ]),
    ];
}

/**
 * Store the items of `POST /collectables`: those that aren't the server's
 * (no lore, glint or level above the game's) are left out
 * @param database - The history database
 * @param submission - The report, its account, the trusted accounts and the time
 * @returns Published from a trusted account, else pending; invalid when no item is the server's
 */
export async function storeCollectables(database: D1Database, submission: CollectablesSubmission): Promise<CollectablesOutcome> {
    const { report, by, trusted, now } = submission;
    const items = report.items.filter(item => serverItemReasons(item).length > 0);
    if (items.length === 0) { return 'invalid'; }
    const keyed = await Promise.all(items.map(async item => ({ key: await collectableKey(item), item })));
    const reporter = { by, now, isTrusted: trusted.has(by) };
    await database.batch([
        ...keyed.map(entry => itemStatement(database, entry, reporter)),
        ...keyed.flatMap(entry => placeStatements(database, entry, reporter)),
        ...tidy(database, trusted, { now, keys: keyed.map(entry => entry.key) }),
    ]);
    return reporter.isTrusted ? 'published' : 'pending';
}
