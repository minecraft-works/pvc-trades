/**
 * Stacks of map art made by hand (ADR-049 section 17, migration 0017): a
 * trusted player's browser stacks photos (a picture's hash, or a larger
 * picture's key) the page didn't stack, sets them apart, or gives them back
 * to the automatic stacks of near copies (`POST /map-art/stacks`); no photo is
 * ever deleted. Every change is also logged, for good, so the automatic
 * stacks can learn from them. Read by the history Worker (`GET /map-art/groups`).
 *
 * @module workers/sync/map-art-stacks
 */

import type { MapArtStackMove } from '../../src/contracts/map-art-reports.js';
import type { D1Database } from '../history/d1.js';

/**
 * Stack photos by hand (a stack made if new, or each apart), or give them back to the automatic stacks
 * @param database - The history database
 * @param change - Who, when, and the photos with where they go
 * @param change.by - The account
 * @param change.now - Current time (ms since the epoch)
 * @param change.move - The photos and their stack
 */
export async function moveMapArtStack(database: D1Database, change: { readonly by: string; readonly now: number; readonly move: MapArtStackMove }): Promise<void> {
    const { by, now, move } = change;
    const photos = JSON.stringify(move.photos);
    await database.batch([
        // Logged first, with the stack each photo leaves
        database.prepare(`INSERT INTO map_stack_log (at, account, photo, from_stack, to_stack)
            SELECT ?1, ?2, p.value, s.stack, nullif(?3, '') FROM json_each(?4) p LEFT JOIN map_stack_member s ON s.photo = p.value`)
            .bind(now, by, move.to ?? '', photos),
        move.to === undefined
            ? database.prepare('DELETE FROM map_stack_member WHERE photo IN (SELECT value FROM json_each(?1))').bind(photos)
            : database.prepare(`INSERT INTO map_stack_member (photo, stack, account, at) SELECT value, ?1, ?2, ?3 FROM json_each(?4) WHERE true
                ON CONFLICT (photo) DO UPDATE SET stack = excluded.stack, account = excluded.account, at = excluded.at`).bind(move.to, by, now, photos),
    ]);
}
