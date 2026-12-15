/**
 * Unit tests for resolving "me" and the words for it (src/search/nearby-origin.ts)
 */
import { describe, expect, test } from 'vitest';

import { type KnownPosition, type MyPosition, type NearbyFilter, SPAWN_ORIGIN } from './nearby.js';
import { describeDistanceColumn, describeNearby, resolveDistanceOrigin } from './nearby-origin.js';

const NEAR_ME: NearbyFilter = { radius: 1000, origin: 'me' };
const LIVE: KnownPosition = { x: 800, z: 400, world: 'overworld', at: 2 };
const LAST: KnownPosition = { x: -50, z: 10, world: 'the_nether', at: 1 };
const me = (overrides: Partial<MyPosition>): MyPosition => ({ name: 'Steve', status: 'online', live: LIVE, last: LAST, ...overrides });

describe('resolveDistanceOrigin', () => {
    test('is spawn without the filter, or when it measures from spawn', () => {
        expect(resolveDistanceOrigin(undefined, me({}))).toBe(SPAWN_ORIGIN);
        expect(resolveDistanceOrigin({ radius: 500, origin: 'spawn' }, me({}))).toBe(SPAWN_ORIGIN);
    });

    test('is the live position while the player is online', () => {
        expect(resolveDistanceOrigin(NEAR_ME, me({}))).toEqual({ x: 800, z: 400, world: 'overworld', kind: 'live' });
    });

    test('falls back to where the player was last seen, saying why', () => {
        expect(resolveDistanceOrigin(NEAR_ME, me({ status: 'offline', live: undefined }))).toEqual({ x: -50, z: 10, world: 'the_nether', kind: 'last', fallback: 'offline' });
        expect(resolveDistanceOrigin(NEAR_ME, me({ status: 'locating', live: undefined })).fallback).toBe('locating');
    });

    test('falls back to spawn without a name or a known position', () => {
        expect(resolveDistanceOrigin(NEAR_ME, me({ name: '' }))).toEqual({ ...SPAWN_ORIGIN, fallback: 'no-name' });
        expect(resolveDistanceOrigin(NEAR_ME, me({ status: 'offline', live: undefined, last: undefined }))).toEqual({ ...SPAWN_ORIGIN, fallback: 'offline' });
        expect(resolveDistanceOrigin(NEAR_ME, me({ status: 'idle', live: undefined, last: undefined }))).toEqual({ ...SPAWN_ORIGIN, fallback: 'locating' });
    });

    test('in the End, "me" is where the player was last seen in the overworld or the Nether, else spawn', () => {
        expect(resolveDistanceOrigin(NEAR_ME, me({ status: 'in-end', live: undefined }))).toEqual({ x: -50, z: 10, world: 'the_nether', kind: 'last', fallback: 'in-end' });
        expect(resolveDistanceOrigin(NEAR_ME, me({ status: 'in-end', live: undefined, last: undefined }))).toEqual({ ...SPAWN_ORIGIN, fallback: 'in-end' });
        // An End position that got through anyway is never the origin
        const inEnd: KnownPosition = { x: 100, z: 0, world: 'the_end', at: 3 };
        expect(resolveDistanceOrigin(NEAR_ME, me({ live: inEnd }))).toEqual({ x: -50, z: 10, world: 'the_nether', kind: 'last', fallback: 'in-end' });
        expect(resolveDistanceOrigin(NEAR_ME, me({ status: 'offline', live: undefined, last: inEnd }))).toEqual({ ...SPAWN_ORIGIN, fallback: 'offline' });
    });
});

describe('labels', () => {
    test('the pill says where the distances come from', () => {
        const live = resolveDistanceOrigin(NEAR_ME, me({}));
        expect(describeNearby(NEAR_ME, live, 'Steve')).toEqual({ label: '1k of me', title: `Within ${(1000).toLocaleString()} blocks of Steve (live)` });
        const offline = resolveDistanceOrigin(NEAR_ME, me({ status: 'offline', live: undefined }));
        expect(describeNearby(NEAR_ME, offline, 'Steve').label).toBe('1k of me (offline)');
        expect(describeNearby(NEAR_ME, offline, 'Steve').title).toContain('where Steve was last seen (-50, 10)');
        const inEnd = resolveDistanceOrigin(NEAR_ME, me({ status: 'in-end', live: undefined }));
        expect(describeNearby(NEAR_ME, inEnd, 'Steve').label).toBe('1k of me (in the End)');
        expect(describeNearby(NEAR_ME, inEnd, 'Steve').title).toContain('where Steve was last seen (-50, 10); Steve is in the End');
        expect(describeNearby(NEAR_ME, resolveDistanceOrigin(NEAR_ME, me({ status: 'in-end', live: undefined, last: undefined })), 'Steve').title)
            .toContain('spawn (0, 0): Steve is in the End');
        const unknown = resolveDistanceOrigin(NEAR_ME, me({ status: 'offline', live: undefined, last: undefined }));
        expect(describeNearby(NEAR_ME, unknown, 'Steve')).toEqual({ label: '1k of spawn', title: `Within ${(1000).toLocaleString()} blocks of spawn (0, 0): Steve is not online` });
        expect(describeNearby(NEAR_ME, resolveDistanceOrigin(NEAR_ME, me({ name: '' })), '').label).toBe('1k of spawn');
        expect(describeNearby({ radius: 250, origin: 'spawn' }, SPAWN_ORIGIN, 'Steve').label).toBe('250 of spawn');
    });

    test('the Dist column says whether the game or the map server gives the player\'s position', () => {
        const inGame = resolveDistanceOrigin(NEAR_ME, me({ live: { ...LIVE, inGame: true } }));
        expect(inGame).toEqual({ x: 800, z: 400, world: 'overworld', kind: 'live', inGame: true });
        expect(describeDistanceColumn(inGame, 'Steve')).toContain('from Steve (in game)');
        expect(describeDistanceColumn(resolveDistanceOrigin(NEAR_ME, me({})), 'Steve')).toContain('from Steve (live)');
    });

    test('the Dist column names its origin', () => {
        expect(describeDistanceColumn(SPAWN_ORIGIN, '')).toBe('Overworld distance from spawn (0, 0) (Nether shops: their coordinates ×8; End shops: from the End\'s 0, 0)');
        expect(describeDistanceColumn(resolveDistanceOrigin(NEAR_ME, me({ status: 'locating', live: undefined })), 'Steve')).toContain('where Steve was last seen, while looking for them');
        expect(describeDistanceColumn(resolveDistanceOrigin(NEAR_ME, me({ status: 'locating', live: undefined, last: undefined })), 'Steve')).toContain('spawn (0, 0), while looking for Steve');
    });
});
