/**
 * The JSON Schemas of the contracts (ADR-051), made from their Valibot
 * schemas for the game mod, which validates the examples and its own
 * messages with them. `npm run contracts:generate` writes them to
 * docs/contracts/; a unit test fails when the committed ones are stale.
 *
 * Checks JSON Schema can't express (`v.check`: a link has all of its fields
 * or none, a piece's cells fill its width × height…) are only in the
 * Valibot schemas and the docs; the schemas say so in `$comment`.
 *
 * @module scripts/contracts/contract-schemas
 */

import { type ConversionConfig, toJsonSchema } from '@valibot/to-json-schema';
import type * as v from 'valibot';

import { CollectablesIndexSchema, CollectablesReportSchema } from '../../src/contracts/collectables.js';
import { MapArtIndexSchema } from '../../src/contracts/map-art-index.js';
import { MapArtBundlesSchema, MapArtGroupMoveSchema, MapArtPieceSchema, MapArtReportSchema, MapArtSeenSchema, MapArtStackMoveSchema } from '../../src/contracts/map-art-reports.js';
import { ReportedShopSchema } from '../../src/contracts/reported-shops.js';
import { ShopDealsSchema } from '../../src/contracts/shop-deals.js';
import { DeviceCredentialsSchema, DeviceListSchema, DeviceRegistrationSchema, PairingCodeSchema } from '../../src/contracts/sync-devices.js';
import { ClientMessageSchema, ServerMessageSchema } from '../../src/contracts/sync-messages.js';
import { type SyncCollection, valueSchema } from '../../src/contracts/sync-values.js';

/** A contract's JSON Schema: its file in docs/contracts, what it is and its Valibot schema */
interface ContractSchema {
    readonly name: string;
    readonly title: string;
    readonly source: string;
    readonly schema: v.GenericSchema;
}

/**
 * The schema of a collection's value
 * @param collection - Collection
 * @param key - A key of it
 * @returns Its schema
 */
function value(collection: SyncCollection, key: string): v.GenericSchema {
    const schema = valueSchema(collection, key);
    if (!schema) { throw new Error(`${collection} has no key ${key}`); }
    return schema;
}

const SYNC_VALUES = 'src/contracts/sync-values.ts';
const MAP_ART_REPORTS = 'src/contracts/map-art-reports.ts';

/** Every contract with a JSON Schema, by file name in docs/contracts */
const CONTRACT_SCHEMAS: readonly ContractSchema[] = [
    { name: 'sync-client-message', title: 'A message a device sends over the sync WebSocket', source: 'src/contracts/sync-messages.ts', schema: ClientMessageSchema },
    { name: 'sync-server-message', title: 'A message the sync server sends over the WebSocket', source: 'src/contracts/sync-messages.ts', schema: ServerMessageSchema },
    { name: 'sync-device-registration', title: 'Body of POST /accounts and POST /pairing/claim', source: 'src/contracts/sync-devices.ts', schema: DeviceRegistrationSchema },
    { name: 'sync-device-credentials', title: 'Answer of POST /accounts and POST /pairing/claim', source: 'src/contracts/sync-devices.ts', schema: DeviceCredentialsSchema },
    { name: 'sync-pairing-code', title: 'Answer of POST /pairing', source: 'src/contracts/sync-devices.ts', schema: PairingCodeSchema },
    { name: 'sync-device-list', title: 'Answer of GET /devices', source: 'src/contracts/sync-devices.ts', schema: DeviceListSchema },
    { name: 'sync-value-cart', title: 'Value of a cart entry', source: SYNC_VALUES, schema: value('cart', '') },
    { name: 'sync-value-route', title: 'Value of the route entry, key plan', source: SYNC_VALUES, schema: value('route', 'plan') },
    { name: 'sync-value-progress', title: 'Value of a progress entry', source: SYNC_VALUES, schema: value('progress', '') },
    { name: 'sync-value-watchlist', title: 'Value of a watchlist entry', source: SYNC_VALUES, schema: value('watchlist', '') },
    { name: 'sync-value-hidden', title: 'Value of a hidden entry', source: SYNC_VALUES, schema: value('hidden', '') },
    { name: 'sync-value-prefs-player', title: 'Value of the prefs entry player', source: SYNC_VALUES, schema: value('prefs', 'player') },
    { name: 'sync-value-prefs-flip-alerts', title: 'Value of the prefs entry flipAlerts', source: SYNC_VALUES, schema: value('prefs', 'flipAlerts') },
    { name: 'sync-value-bookmarks', title: 'Value of a bookmarks entry', source: SYNC_VALUES, schema: value('bookmarks', '') },
    { name: 'reported-shop', title: 'Body of POST /shops', source: 'src/contracts/reported-shops.ts', schema: ReportedShopSchema },
    { name: 'map-art-report', title: 'Body of POST /map-art', source: MAP_ART_REPORTS, schema: MapArtReportSchema },
    { name: 'map-art-piece', title: 'Body of POST /map-art/piece', source: MAP_ART_REPORTS, schema: MapArtPieceSchema },
    { name: 'map-art-seen', title: 'Body of POST /map-art/seen', source: MAP_ART_REPORTS, schema: MapArtSeenSchema },
    { name: 'map-art-groups', title: 'Body of POST /map-art/groups', source: MAP_ART_REPORTS, schema: MapArtGroupMoveSchema },
    { name: 'map-art-stacks', title: 'Body of POST /map-art/stacks', source: MAP_ART_REPORTS, schema: MapArtStackMoveSchema },
    { name: 'map-art-bundles', title: 'Body of POST /map-art/bundles', source: MAP_ART_REPORTS, schema: MapArtBundlesSchema },
    { name: 'map-art-index', title: 'The map art index, GET /map-art', source: 'src/contracts/map-art-index.ts', schema: MapArtIndexSchema },
    { name: 'collectables-report', title: 'Body of POST /collectables', source: 'src/contracts/collectables.ts', schema: CollectablesReportSchema },
    { name: 'collectables-index', title: 'The collectables the game mods saw, GET /collectables', source: 'src/contracts/collectables.ts', schema: CollectablesIndexSchema },
    { name: 'shop-deals', title: 'The shop deals, GET /shop-deals', source: 'src/contracts/shop-deals.ts', schema: ShopDealsSchema },
];

/** Actions JSON Schema can't express, left to the Valibot schema: checks, finite numbers, trimming */
const VALIBOT_ONLY: ReadonlySet<string> = new Set(['check', 'finite', 'trim']);

/** How the schemas are converted: what the mod is sent or reads (the input), and any other action fails */
const CONVERSION: ConversionConfig = {
    target: 'draft-2020-12',
    typeMode: 'input',
    errorMode: 'throw',
    overrideAction: ({ valibotAction, jsonSchema }) => {
        if (VALIBOT_ONLY.has(valibotAction.type)) { return jsonSchema; }
        // The `u` flag only makes `\w` and ranges strict in JavaScript; the pattern is the same without it
        const flags: unknown = valibotAction.type === 'regex' && 'requirement' in valibotAction && valibotAction.requirement instanceof RegExp
            ? valibotAction.requirement.flags
            : undefined;
        return flags === 'u' ? jsonSchema : undefined;
    },
};

/**
 * The JSON Schema files of the contracts
 * @returns Their text by path from the repository root
 */
export function contractSchemaFiles(): ReadonlyMap<string, string> {
    return new Map(CONTRACT_SCHEMAS.map(({ name, title, source, schema }) => {
        const { $schema, ...rest } = toJsonSchema(schema, CONVERSION);
        const document = {
            $schema,
            $id: `https://github.com/minecraft-works/pvc-trades/blob/main/docs/contracts/${name}.schema.json`,
            title,
            $comment: `Generated from ${source} by npm run contracts:generate (ADR-051); do not edit. Checks across fields are only in the Valibot schema and the docs.`,
            ...rest,
        };
        return [`docs/contracts/${name}.schema.json`, `${JSON.stringify(document, undefined, 2)}\n`];
    }));
}
