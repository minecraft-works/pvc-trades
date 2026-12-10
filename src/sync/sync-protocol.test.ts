import { readdirSync, readFileSync } from 'node:fs';

import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import {
    ClientMessageSchema,
    DeviceCredentialsSchema,
    DeviceListSchema,
    DeviceRegistrationSchema,
    PairingCodeSchema,
    parseValue,
    ReportedShopSchema,
    ServerMessageSchema,
    SYNC_COLLECTIONS,
} from './sync-protocol.js';

/** The examples of docs/sync-protocol.md, which the game mod's repository tests against too */
const EXAMPLES = new URL('../../docs/sync-protocol/examples/', import.meta.url);

const SCHEMAS: Readonly<Record<string, v.GenericSchema>> = {
    'client-': ClientMessageSchema,
    'server-': ServerMessageSchema,
    'http-register': DeviceRegistrationSchema,
    'http-credentials': DeviceCredentialsSchema,
    'http-pairing-code': PairingCodeSchema,
    'http-devices': DeviceListSchema,
    'http-shop': ReportedShopSchema,
};

const files = readdirSync(EXAMPLES).filter(name => name.endsWith('.json'));

describe('sync protocol examples', () => {
    test.each(files)('%s is valid', (name) => {
        const example: unknown = JSON.parse(readFileSync(new URL(name, EXAMPLES), 'utf8'));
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
