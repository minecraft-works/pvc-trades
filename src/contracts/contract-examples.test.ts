import { readdirSync, readFileSync } from 'node:fs';

import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { CollectablesReportSchema } from './collectables.js';
import { MapArtIndexSchema } from './map-art-index.js';
import { MapArtBundlesSchema, MapArtPieceSchema, MapArtReportSchema, MapArtSeenSchema } from './map-art-reports.js';
import { ReportedShopSchema } from './reported-shops.js';
import { ShopDealsSchema } from './shop-deals.js';
import { DeviceCredentialsSchema, DeviceListSchema, DeviceRegistrationSchema, PairingCodeSchema } from './sync-devices.js';
import { ClientMessageSchema, ServerMessageSchema } from './sync-messages.js';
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
    'http-collectables': CollectablesReportSchema,
};

/** Messages from a newer device or server, which the protocol says how to answer (docs/sync-protocol.md "Compatibility") */
const FUTURE = /^(?:client|server)-(?:unknown-|hello-unsupported-|[a-z]+-unknown-collection)/u;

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
        expect(new Set(types)).toEqual(new Set(['hello', 'ops', 'presence', 'ping', 'welcome', 'changes', 'ack', 'watchers', 'devices', 'error', 'revoked', 'pong']));
        const collections = files.map(name => /^value-(?<collection>[a-z]+)/u.exec(name)?.groups?.['collection']).filter(Boolean);
        expect(new Set(collections)).toEqual(new Set(SYNC_COLLECTIONS));
    });
});

describe('messages from a newer device or server', () => {
    test('every one has an example', () => {
        expect(new Set(files.filter(name => FUTURE.test(name)))).toEqual(new Set([
            'client-hello-unsupported-version.json', 'client-ops-unknown-collection.json', 'client-unknown-field.json', 'client-unknown-type.json',
            'server-changes-unknown-collection.json', 'server-unknown-field.json', 'server-unknown-type.json', 'server-welcome-unknown-collection.json',
        ]));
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
});
