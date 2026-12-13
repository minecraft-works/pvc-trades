import { readFileSync } from 'node:fs';

import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from './limits.js';
import { ClientMessageSchema, readServerMessage, ServerMessageSchema, SYNC_PROTOCOL_VERSION } from './sync-messages.js';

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
});

describe('readServerMessage', () => {
    test('reads a message the server sends', () => {
        expect(readServerMessage(read('server-ack.json'))).toEqual({ type: 'ack', id: 7, rev: 44 });
    });

    test('ignores a message of a type it doesn\'t know', () => {
        expect(readServerMessage(read('server-unknown-type.json'))).toBeUndefined();
    });

    test('reads a message with a field it doesn\'t know, without that field', () => {
        expect(readServerMessage(read('server-unknown-field.json'))).toEqual({ type: 'ack', id: 7, rev: 44 });
    });

    test('ignores what isn\'t a valid message', () => {
        expect(readServerMessage('{"type":')).toBeUndefined();
        expect(readServerMessage(new ArrayBuffer(2))).toBeUndefined();
        expect(readServerMessage('{"type":"ack","id":"7","rev":44}')).toBeUndefined();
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
