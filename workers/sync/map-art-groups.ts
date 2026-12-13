/**
 * Groups of map art made by hand (ADR-049 section 15, migration 0014): a
 * trusted player's browser puts maps in a group (`POST /map-art/groups`), back
 * to the automatic grouping by colour (without `to`), or ungroups a whole group
 * (`DELETE /map-art/groups/<id>`); no picture is ever deleted. Every change
 * is also logged, for good, so the automatic grouping can learn from them.
 * A group without maps is dropped. Read by the history Worker
 * (`GET /map-art/groups`).
 *
 * @module workers/sync/map-art-groups
 */

import type { MapArtGroupMove } from '../../src/contracts/map-art-reports.js';
import type { D1Database } from '../history/d1.js';

/** A change and who made it */
interface GroupChange {
    readonly by: string;
    /** Current time (ms since the epoch) */
    readonly now: number;
}

/** Drops the groups left without maps */
const DROP_EMPTY_GROUPS = 'DELETE FROM map_group WHERE id NOT IN (SELECT group_id FROM map_group_member)';

/**
 * Move maps into a group made by hand (made if new), or back to the automatic grouping
 * @param database - The history database
 * @param change - Who, when, and the maps with where they go
 */
export async function moveMapArtGroup(database: D1Database, change: GroupChange & { readonly move: MapArtGroupMove }): Promise<void> {
    const { by, now, move } = change;
    const maps = JSON.stringify(move.maps);
    await database.batch([
        // Logged first, with the group each map leaves
        database.prepare(`INSERT INTO map_group_log (at, account, map, from_group, to_group, action)
            SELECT ?1, ?2, m.value, g.group_id, nullif(?3, ''), 'move' FROM json_each(?4) m LEFT JOIN map_group_member g ON g.map = m.value`)
            .bind(now, by, move.to ?? '', maps),
        ...(move.to === undefined
            ? [database.prepare('DELETE FROM map_group_member WHERE map IN (SELECT value FROM json_each(?1))').bind(maps)]
            : [
                database.prepare('INSERT OR IGNORE INTO map_group (id, account, created_at) VALUES (?1, ?2, ?3)').bind(move.to, by, now),
                database.prepare(`INSERT INTO map_group_member (map, group_id, account, at) SELECT value, ?1, ?2, ?3 FROM json_each(?4) WHERE true
                    ON CONFLICT (map) DO UPDATE SET group_id = excluded.group_id, account = excluded.account, at = excluded.at`).bind(move.to, by, now, maps),
            ]),
        database.prepare(DROP_EMPTY_GROUPS),
    ]);
}

/**
 * Ungroup a group made by hand: its maps go back to the automatic grouping
 * @param database - The history database
 * @param change - Who, when, and the group
 * @returns False when there is no such group
 */
export async function ungroupMapArt(database: D1Database, change: GroupChange & { readonly id: string }): Promise<boolean> {
    const { by, now, id } = change;
    const { results } = await database.prepare('SELECT id FROM map_group WHERE id = ?1').bind(id).all();
    if (results.length === 0) { return false; }
    await database.batch([
        database.prepare(`INSERT INTO map_group_log (at, account, map, from_group, to_group, action)
            SELECT ?1, ?2, map, group_id, NULL, 'ungroup' FROM map_group_member WHERE group_id = ?3`).bind(now, by, id),
        database.prepare('DELETE FROM map_group_member WHERE group_id = ?1').bind(id),
        database.prepare(DROP_EMPTY_GROUPS),
    ]);
    return true;
}
