/**
 * Rolling back a trusted account's map art (ADR-049 section 16): everything
 * the account last reported or arranged leaves the website, and the pieces
 * it took off come back. One D1 batch, so it applies whole or not at all,
 * and safe to run twice. Untrust the account first, or its next report
 * publishes again.
 * @module scripts/history/unpublish-map-art
 */

import type { D1Client, D1Statement } from './d1-client.js';

/** The tables a rollback changes, in the order the counts are shown */
const TABLES = ['map_art', 'map_art_pending', 'map_gallery', 'map_piece', 'map_place', 'map_bundle', 'map_group_member', 'map_stack_member'] as const;

/**
 * The statements that unpublish an account's map art
 * @param account - Account id (the part of a token before the dot)
 * @returns One batch: as many statements as the D1 client sends at once
 */
function unpublishStatements(account: string): D1Statement[] {
    const parameters = [account];
    const statements = [
        'DELETE FROM map_art WHERE account = ?1',
        'DELETE FROM map_art_pending WHERE account = ?1',
        'DELETE FROM map_gallery WHERE account = ?1',
        'DELETE FROM map_bundle WHERE account = ?1',
        'DELETE FROM map_place WHERE account = ?1',
        // The pieces it removed by hand are shown again; who reported them first is not kept
        "UPDATE map_piece SET pending = 0, account = '' WHERE account = ?1 AND pending = 2",
        'DELETE FROM map_piece_cell WHERE key IN (SELECT key FROM map_piece WHERE account = ?1)',
        'DELETE FROM map_piece WHERE account = ?1',
        'DELETE FROM map_group_member WHERE account = ?1',
        // Its groups go once nobody else's maps are in them; the group log keeps every change
        'DELETE FROM map_group WHERE account = ?1 AND id NOT IN (SELECT group_id FROM map_group_member)',
        // Its stacks and photos set apart go back to the near copies; the stack log keeps every change
        'DELETE FROM map_stack_member WHERE account = ?1',
    ];
    return statements.map(sql => ({ sql, parameters }));
}

/**
 * How many rows of each table the account last reported
 * @param client - D1 client
 * @param account - Account id
 * @returns Rows per table
 */
export async function countAccountRows(client: D1Client, account: string): Promise<Record<string, number>> {
    const columns = TABLES.map(table => `(SELECT count(*) FROM ${table} WHERE account = ?1) AS ${table}`).join(', ');
    const [row] = await client.query(`SELECT ${columns}`, [account]);
    return Object.fromEntries(TABLES.map(table => [table, Number(row?.[table] ?? 0)]));
}

/**
 * Unpublish an account's map art
 * @param client - D1 client
 * @param account - Account id
 */
export async function unpublishMapArt(client: D1Client, account: string): Promise<void> {
    await client.batch(unpublishStatements(account));
}
