import { readFileSync } from 'node:fs';

import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from './limits.js';
import { ClientMessageSchema, knownTravel, readServerMessage, ServerMessageSchema, SYNC_PROTOCOL_VERSION } from './sync-messages.js';

/**
 * Read an example of docs/sync-protocol.md as text
 * @param name - Its file name
 * @returns Its text
 */
function read(name: string): string {
    return readFileSync(new URL(`../../docs/sync-protocol/examples/${name}`, import.meta.url), 'utf8');
}

const client = (message: unknown): boolean => v.safeParse(ClientMessageSchema, message).success;
const server = (message: unknown): boolean => v.safeParse(ServerMessageSchema, message).success;

const PRESENCE = { type: 'presence', player: 'Steve', x: 101.5, y: 64, z: 198.25, world: 'overworld' };

describe('ClientMessageSchema', () => {
    test('hello carries this version of the protocol', () => {
        expect(client({ type: 'hello', v: SYNC_PROTOCOL_VERSION, token: 't' })).toBe(true);
        expect(client({ type: 'hello', v: SYNC_PROTOCOL_VERSION + 1, token: 't' })).toBe(false);
        expect(client({ type: 'hello', v: SYNC_PROTOCOL_VERSION, token: 't'.repeat(101) })).toBe(false);
    });

    test('ops carries 1 to 100 operations', () => {
        const op = { c: 'progress', k: 'key', v: true };
        expect(client({ type: 'ops', id: 1, ops: Array.from({ length: SYNC_LIMITS.MAX_OPS_PER_MESSAGE }, () => op) })).toBe(true);
        expect(client({ type: 'ops', id: 1, ops: Array.from({ length: SYNC_LIMITS.MAX_OPS_PER_MESSAGE + 1 }, () => op) })).toBe(false);
        expect(client({ type: 'ops', id: 1, ops: [] })).toBe(false);
        expect(client({ type: 'ops', id: -1, ops: [op] })).toBe(false);
    });

    test('presence has a Minecraft player name and a finite position; yaw is optional', () => {
        expect(client(PRESENCE)).toBe(true);
        expect(client({ ...PRESENCE, yaw: -90 })).toBe(true);
        expect(client({ ...PRESENCE, player: '' })).toBe(false);
        expect(client({ ...PRESENCE, player: 'p'.repeat(SYNC_LIMITS.MAX_PLAYER_CHARS + 1) })).toBe(false);
        expect(client({ ...PRESENCE, x: Number.NaN })).toBe(false);
    });

    test('presence may say how the player travels (any short word), how fast (0 to 200) and the block of the shop they look at', () => {
        const look = { x: 100, y: 64, z: 200, world: 'overworld' };
        expect(client({ ...PRESENCE, travel: 'elytra', speed: 29.5, look })).toBe(true);
        expect(client({ ...PRESENCE, travel: 'hot_air_balloon' })).toBe(true);
        expect(client({ ...PRESENCE, travel: 'Elytra!' })).toBe(false);
        expect(client({ ...PRESENCE, speed: -1 })).toBe(false);
        expect(client({ ...PRESENCE, speed: 200.1 })).toBe(false);
        expect(client({ ...PRESENCE, look: { ...look, x: 100.5 } })).toBe(false);
    });

    test('a gone presence needs only the player, and is read as gone whatever else it carries', () => {
        expect(v.safeParse(ClientMessageSchema, { type: 'presence', player: 'Steve', gone: true }).output).toEqual({ type: 'presence', player: 'Steve', gone: true });
        expect(v.safeParse(ClientMessageSchema, { ...PRESENCE, gone: true }).output).toEqual({ type: 'presence', player: 'Steve', gone: true });
        expect(client({ type: 'presence', player: 'Steve', gone: false })).toBe(false);
    });

    test('a server refuses a type or a version it doesn\'t know, and reads a field it doesn\'t know as missing', () => {
        expect(client(JSON.parse(read('client-unknown-type.json')))).toBe(false);
        expect(client(JSON.parse(read('client-hello-unsupported-version.json')))).toBe(false);
        expect(v.safeParse(ClientMessageSchema, JSON.parse(read('client-unknown-field.json'))).output).not.toHaveProperty('pitch');
    });
});

describe('ServerMessageSchema', () => {
    test('welcome lists at most the last 100 applied ops', () => {
        const welcome = JSON.parse(read('server-welcome.json')) as Record<string, unknown>;
        expect(server({ ...welcome, applied: Array.from({ length: 100 }, (_unused, index) => index) })).toBe(true);
        expect(server({ ...welcome, applied: Array.from({ length: 101 }, (_unused, index) => index) })).toBe(false);
    });

    test('an error has a known code, and an id only for refused ops', () => {
        expect(server({ type: 'error', code: 'limit', id: 3 })).toBe(true);
        expect(server({ type: 'error', code: 'hello-first' })).toBe(true);
        expect(server({ type: 'error', code: 'busy' })).toBe(false);
    });

    test('a device id is 1 to 32 base64url characters', () => {
        expect(server({ type: 'changes', rev: 1, by: `${'a-_'.repeat(10)}zz`, entries: [] })).toBe(true);
        expect(server({ type: 'changes', rev: 1, by: 'a'.repeat(33), entries: [] })).toBe(false);
        expect(server({ type: 'changes', rev: 1, by: 'a.b', entries: [] })).toBe(false);
    });

    test('devices may say which device joined or was removed, each a device id', () => {
        expect(server({ type: 'devices' })).toBe(true);
        expect(server({ type: 'devices', joined: 'bW9kIGRldmljZQ' })).toBe(true);
        expect(server({ type: 'devices', removed: 'bW9kIGRldmljZQ' })).toBe(true);
        expect(server({ type: 'devices', joined: 'a.b' })).toBe(false);
        expect(server({ type: 'devices', removed: 7 })).toBe(false);
    });
});

describe('readServerMessage', () => {
    test('reads a message the server sends', () => {
        expect(readServerMessage(read('server-ack.json'))).toEqual({ type: 'ack', id: 7, rev: 44 });
    });

    test('ignores a message of a type it doesn\'t know', () => {
        expect(readServerMessage(read('server-unknown-type.json'))).toBeUndefined();
    });

    test('reads devices, and a field a newer server adds to it as missing', () => {
        expect(readServerMessage(read('server-devices.json'))).toEqual({ type: 'devices', joined: 'bW9kIGRldmljZQ' });
        expect(readServerMessage(read('server-devices-removed.json'))).toEqual({ type: 'devices', removed: 'bW9kIGRldmljZQ' });
        expect(readServerMessage('{"type":"devices","renamed":"bW9kIGRldmljZQ"}')).toEqual({ type: 'devices' });
    });

    test('a reader of the version before devices ignores it, as any type it doesn\'t know, and reads the rest', () => {
        const before = v.variant('type', ServerMessageSchema.options.filter(option => option.entries.type.literal !== 'devices'));
        expect(v.safeParse(before, JSON.parse(read('server-devices.json'))).success).toBe(false);
        expect(v.safeParse(before, JSON.parse(read('server-watchers.json'))).success).toBe(true);
    });

    test('reads a message with a field it doesn\'t know, without that field', () => {
        expect(readServerMessage(read('server-unknown-field.json'))).toEqual({ type: 'ack', id: 7, rev: 44 });
    });

    test('ignores what isn\'t a valid message', () => {
        expect(readServerMessage('{"type":')).toBeUndefined();
        expect(readServerMessage(new ArrayBuffer(2))).toBeUndefined();
        expect(readServerMessage('{"type":"ack","id":"7","rev":44}')).toBeUndefined();
    });

    test('reads a presence with how the player travels and what they look at, and one saying they are gone', () => {
        expect(readServerMessage(read('server-presence-travel.json'))).toMatchObject({ travel: 'elytra', speed: 29.5, look: { x: 100, y: 64, z: 200, world: 'overworld' } });
        expect(readServerMessage(read('server-presence-gone.json'))).toEqual({ type: 'presence', deviceId: 'bW9kIGRldmljZQ', player: 'Steve', gone: true, at: 1_796_735_001_000 });
    });

    test('a page of the shape before gone (a position always) ignores a gone presence it can\'t read, and reads the new fields as missing', () => {
        const before = v.object({
            type: v.literal('presence'), deviceId: v.string(), player: v.string(),
            x: v.number(), y: v.number(), z: v.number(), world: v.string(), yaw: v.optional(v.number()), at: v.number(),
        });
        expect(v.safeParse(before, JSON.parse(read('server-presence-gone.json'))).success).toBe(false);
        expect(v.safeParse(before, JSON.parse(read('server-presence-travel.json'))).output).not.toHaveProperty('travel');
    });

    test('knows the ways of travelling of this version; any other counts as none', () => {
        expect(knownTravel('boat')).toBe('boat');
        expect(knownTravel('hot_air_balloon')).toBeUndefined();
        expect(knownTravel(undefined)).toBeUndefined();
    });

    test('reads changes with an entry of a collection it doesn\'t know, without that entry', () => {
        expect(readServerMessage(read('server-changes-unknown-collection.json'))).toEqual({
            type: 'changes', rev: 45, by: 'b3RoZXIgZGV2aWNl',
            entries: [{ c: 'progress', k: '100,64,200,overworld,Elytra,Diamond|1:32', v: true }],
        });
    });

    test('reads a welcome with an entry of a collection it doesn\'t know, without that entry', () => {
        expect(readServerMessage(read('server-welcome-unknown-collection.json'))).toMatchObject({
            type: 'welcome', rev: 45, full: true,
            entries: [{ c: 'watchlist', k: 'beacon', v: { addedAt: 1_796_735_000_000 } }],
        });
    });
});

describe('entries of a collection a newer version added', () => {
    test('the server\'s messages may carry them', () => {
        expect(server(JSON.parse(read('server-changes-unknown-collection.json')))).toBe(true);
        expect(server(JSON.parse(read('server-welcome-unknown-collection.json')))).toBe(true);
    });

    test('a device may not send them: the server refuses the ops as invalid', () => {
        expect(client(JSON.parse(read('client-ops-unknown-collection.json')))).toBe(false);
    });
});
