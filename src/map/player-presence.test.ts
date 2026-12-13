import { afterEach, describe, expect, test } from 'vitest';

import { clearReportedPositions, isReportedPlayer, REPORTED_POSITION_FRESH_MS, reportPosition, withReportedPositions } from './player-presence.js';
import type { Player } from './player-schema.js';

const STEVE: Player = { uuid: 'u1', name: 'Steve', foreign: false, position: { x: 1, y: 64, z: 1 }, world: 'minecraft_overworld', rotation: { pitch: 0, yaw: 10, roll: 0 } };
const ALEX: Player = { uuid: 'u2', name: 'Alex', foreign: false, position: { x: 5, y: 70, z: 5 } };

afterEach(() => {
    clearReportedPositions();
});

describe('reported positions', () => {
    test('a fresh reported position replaces the map server position of that player', () => {
        reportPosition({ player: 'steve', x: 100.5, y: 65, z: -20, world: 'the_nether', yaw: 90, at: 1000 });

        expect(withReportedPositions([STEVE, ALEX], 1000 + REPORTED_POSITION_FRESH_MS - 1)).toEqual([
            { uuid: 'u1', name: 'Steve', foreign: false, position: { x: 100.5, y: 65, z: -20 }, world: 'the_nether', rotation: { pitch: 0, yaw: 90, roll: 0 } },
            ALEX,
        ]);
    });

    test('a stale reported position is ignored', () => {
        reportPosition({ player: 'Steve', x: 100, y: 65, z: -20, world: 'overworld', at: 1000 });
        expect(withReportedPositions([STEVE], 1000 + REPORTED_POSITION_FRESH_MS)).toEqual([STEVE]);
    });

    test('a player the map server does not list (hidden from the map) is added', () => {
        reportPosition({ player: 'Notch', x: 3, y: 64, z: 4, world: 'overworld', at: 1000 });
        expect(withReportedPositions([ALEX], 1000)).toEqual([
            ALEX,
            { uuid: 'sync:Notch', name: 'Notch', foreign: false, position: { x: 3, y: 64, z: 4 }, world: 'overworld' },
        ]);
    });

    test('a player counts as reported while their last position is fresh', () => {
        reportPosition({ player: 'Steve', x: 1, y: 64, z: 1, world: 'overworld', at: 1000 });

        expect(isReportedPlayer('steve', 1000 + REPORTED_POSITION_FRESH_MS - 1)).toBe(true);
        expect(isReportedPlayer('Steve', 1000 + REPORTED_POSITION_FRESH_MS)).toBe(false);
        expect(isReportedPlayer('Alex', 1000)).toBe(false);
    });
});
