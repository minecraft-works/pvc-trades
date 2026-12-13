import { readdirSync, readFileSync } from 'node:fs';

import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from './limits.js';
import { MapArtIndexSchema } from './map-art-index.js';
import { MapArtBundlesSchema, MapArtPieceSchema, MapArtReportSchema, MapArtSeenSchema } from './map-art-reports.js';
import { PictureHash } from './primitives.js';
import { ReportedShopSchema } from './reported-shops.js';
import { ShopDealsSchema } from './shop-deals.js';
import { DeviceCredentialsSchema, DeviceListSchema, DeviceRegistrationSchema, PairingCodeSchema } from './sync-devices.js';
import { ClientMessageSchema, readServerMessage, ServerMessageSchema } from './sync-messages.js';
import { parseValue, SYNC_COLLECTIONS } from './sync-values.js';

/** The examples of docs/sync-protocol.md, which the game mod's repository tests against too */
const EXAMPLES = new URL('../../docs/sync-protocol/examples/', import.meta.url);

/**
 * Read an example
 * @param url - Its file
 * @returns Its JSON
 */
function readExample(url: URL): unknown {
    return JSON.parse(readFileSync(url, 'utf8'));
}

/**
 * Read an example of the sync protocol as text
 * @param name - Its file name
 * @returns Its text
 */
function read(name: string): string {
    return readFileSync(new URL(name, EXAMPLES), 'utf8');
}

const SCHEMAS: Readonly<Record<string, v.GenericSchema>> = {
    'client-': ClientMessageSchema,
    'server-': ServerMessageSchema,
    'http-register': DeviceRegistrationSchema,
    'http-credentials': DeviceCredentialsSchema,
    'http-pairing-code': PairingCodeSchema,
    'http-devices': DeviceListSchema,
    'http-shop': ReportedShopSchema,
    // Before http-map-art: the first prefix that matches decides
    'http-map-art-bundles': MapArtBundlesSchema,
    'http-map-art-piece': MapArtPieceSchema,
    'http-map-art-seen': MapArtSeenSchema,
    'http-map-art': MapArtReportSchema,
};

/** Messages from a newer device or server, which the protocol says how to answer (docs/sync-protocol.md "Compatibility") */
const FUTURE = /^(?:client|server)-(?:unknown-|hello-unsupported-)/u;

const files = readdirSync(EXAMPLES).filter(name => name.endsWith('.json'));

describe('sync protocol examples', () => {
    test.each(files.filter(name => !FUTURE.test(name)))('%s is valid', (name) => {
        const example = readExample(new URL(name, EXAMPLES));
        if (name.startsWith('value-')) {
            const { c, k, v: value } = example as { c: string; k: string; v: unknown };
            const collection = SYNC_COLLECTIONS.find(candidate => candidate === c);
            expect(collection).toBeDefined();
            expect(parseValue(collection ?? 'cart', k, value)).toEqual(value);
            return;
        }
        const schema = Object.entries(SCHEMAS).find(([prefix]) => name.startsWith(prefix))?.[1];
        expect(schema, `no schema for ${name}`).toBeDefined();
        expect(v.safeParse(schema ?? v.never(), example).issues).toBeUndefined();
    });

    test('every message type and collection has an example', () => {
        const types = files.map(name => /^(?:client|server)-(?<type>[a-z]+)\.json$/u.exec(name)?.groups?.['type']).filter(Boolean);
        expect(new Set(types)).toEqual(new Set(['hello', 'ops', 'presence', 'ping', 'welcome', 'changes', 'ack', 'watchers', 'error', 'revoked', 'pong']));
        const collections = files.map(name => /^value-(?<collection>[a-z]+)/u.exec(name)?.groups?.['collection']).filter(Boolean);
        expect(new Set(collections)).toEqual(new Set(SYNC_COLLECTIONS));
    });
});

describe('messages from a newer device or server', () => {
    test('every one has an example', () => {
        expect(new Set(files.filter(name => FUTURE.test(name)))).toEqual(new Set([
            'client-hello-unsupported-version.json', 'client-unknown-field.json', 'client-unknown-type.json',
            'server-unknown-field.json', 'server-unknown-type.json',
        ]));
    });

    test('a client ignores a message of a type it doesn\'t know', () => {
        expect(readServerMessage(read('server-unknown-type.json'))).toBeUndefined();
    });

    test('a client reads a message with a field it doesn\'t know, without that field', () => {
        expect(readServerMessage(read('server-unknown-field.json'))).toEqual({ type: 'ack', id: 7, rev: 44 });
    });

    test('a server refuses a type or a version it doesn\'t know, and reads a field it doesn\'t know as missing', () => {
        expect(v.safeParse(ClientMessageSchema, JSON.parse(read('client-unknown-type.json'))).success).toBe(false);
        expect(v.safeParse(ClientMessageSchema, JSON.parse(read('client-hello-unsupported-version.json'))).success).toBe(false);
        expect(v.safeParse(ClientMessageSchema, JSON.parse(read('client-unknown-field.json'))).output).not.toHaveProperty('pitch');
    });

    test('a client ignores what isn\'t a message', () => {
        expect(readServerMessage('{"type":')).toBeUndefined();
        expect(readServerMessage(new ArrayBuffer(2))).toBeUndefined();
    });
});

describe('the other documents\' examples', () => {
    test('the shop deals of docs/shop-deals.md', () => {
        const example = readExample(new URL('../../docs/shop-deals/example.json', import.meta.url));

        expect(v.safeParse(ShopDealsSchema, example).issues).toBeUndefined();
    });

    test('the map art index of docs/map-art.md', () => {
        const example = readExample(new URL('../../docs/map-art/example-index.json', import.meta.url));

        expect(v.safeParse(MapArtIndexSchema, example).issues).toBeUndefined();
    });

    test('the map art index keeps the limits and hashes of the other contracts', () => {
        const hash = 'a'.repeat(64);
        const piece = (width: number, key = hash): unknown => ({ v: 1, shops: [], pieces: [{ key, width, at: 1, height: 1, cells: Array.from({ length: width }, () => null) }] });

        expect(v.safeParse(MapArtIndexSchema, piece(SYNC_LIMITS.MAX_PIECE_SIDE)).success).toBe(true);
        expect(v.safeParse(MapArtIndexSchema, piece(SYNC_LIMITS.MAX_PIECE_SIDE + 1)).success).toBe(false);
        for (const key of [hash, hash.toUpperCase(), hash.slice(1)]) {
            expect(v.safeParse(MapArtIndexSchema, piece(1, key)).success).toBe(v.is(PictureHash, key));
        }
    });
});

describe('MapArtReportSchema', () => {
    const report = { ...(readExample(new URL('http-map-art.json', EXAMPLES)) as object) };
    const bundle = { item: { type: 'BUNDLE', name: 'Garden' } };

    test.each([
        ['a bundle\'s slot', { ...report, ...bundle, part: 2, parts: 4 }, true],
        ['a coloured bundle\'s slot', { ...report, item: { type: 'RED_BUNDLE', name: 'Garden' }, part: 0, parts: 1 }, true],
        ['a bundle without its slot', { ...report, ...bundle }, false],
        ['a slot past the bundle', { ...report, ...bundle, part: 4, parts: 4 }, false],
        ['a filled map with a slot', { ...report, part: 0, parts: 1 }, false],
        ['another item type', { ...report, item: { type: 'PAPER', name: '' } }, false],
    ])('%s', (_name, body, valid) => {
        expect(v.safeParse(MapArtReportSchema, body).success).toBe(valid);
    });
});
