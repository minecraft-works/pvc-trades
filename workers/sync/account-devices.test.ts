import { DatabaseSync } from 'node:sqlite';

import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import { DEVICE_SCHEMA, DeviceTable } from './account-devices.js';
import type { SqlStorage, SqlValue } from './runtime.js';

const HOUR = 3_600_000;

/**
 * A device table over an in-memory SQLite database
 * @returns The table
 */
function table(): DeviceTable {
    const database = new DatabaseSync(':memory:');
    const sql: SqlStorage = {
        exec: (query, ...bindings) => {
            const rows = database.prepare(query).all(...bindings) as Record<string, SqlValue>[];
            return { toArray: () => rows };
        },
    };
    for (const statement of DEVICE_SCHEMA) { sql.exec(statement); }
    return new DeviceTable(sql);
}

const device = (id: string): { id: string; hash: string; name: string; kind: 'web' } => ({ id, hash: `hash-${id}`, name: `Device ${id}`, kind: 'web' });

describe('devices', () => {
    test('are listed oldest first, without their hashes', () => {
        const devices = table();
        devices.add({ ...device('b'), kind: 'mod' }, 2);
        devices.add(device('a'), 1);

        expect(devices.list()).toEqual([
            { id: 'a', name: 'Device a', kind: 'web', created: 1, seen: 1 },
            { id: 'b', name: 'Device b', kind: 'mod', created: 2, seen: 2 },
        ]);
    });

    test('an account has at most its limit of devices', () => {
        const devices = table();
        for (let index = 0; index < SYNC_LIMITS.MAX_DEVICES; index += 1) { devices.add(device(String(index)), 1); }

        expect(devices.add(device('one-more'), 1)).toBe(false);
    });

    test('a device is found by its secret\'s hash; its last use is written at most hourly', () => {
        const devices = table();
        devices.add(device('a'), 0);

        expect(devices.authenticate('hash-a', HOUR - 1)).toEqual({ id: 'a', touched: false });
        expect(devices.authenticate('hash-a', HOUR)).toEqual({ id: 'a', touched: true });
        expect(devices.list()[0]?.seen).toBe(HOUR);
        expect(devices.authenticate('hash-x', HOUR)).toBeUndefined();
    });

    test('a removed device is gone; removing one that isn\'t there says so', () => {
        const devices = table();
        devices.add(device('a'), 0);

        expect(devices.remove('a')).toBe(true);
        expect(devices.remove('a')).toBe(false);
        expect(devices.authenticate('hash-a', 0)).toBeUndefined();
    });
});
