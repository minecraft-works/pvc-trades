import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { PlayersDataSchema } from './player-schema.js';

const steve = {
    uuid: '1',
    name: 'Steve',
    foreign: false,
    position: { x: 10.5, y: 64, z: -3 },
    rotation: { pitch: 0, yaw: 90, roll: 0 },
    world: 'minecraft_overworld',
};

describe('PlayersDataSchema', () => {
    test('accepts the map server player list', () => {
        const parsed = v.safeParse(PlayersDataSchema, { players: [steve] });
        expect(parsed.success).toBe(true);
        expect(parsed.output).toEqual({ players: [steve] });
    });

    test('accepts a player without rotation or world', () => {
        const parsed = v.safeParse(PlayersDataSchema, { players: [{ ...steve, rotation: undefined, world: undefined }] });
        expect(parsed.success).toBe(true);
    });

    test('drops fields it does not know', () => {
        const parsed = v.safeParse(PlayersDataSchema, { max: 20, players: [{ ...steve, armor: 3 }] });
        expect(parsed.success && parsed.output).toEqual({ players: [steve] });
    });

    test.each([
        ['no players list', {}],
        ['a position that is not a number', { players: [{ ...steve, position: { x: '1', y: 64, z: 0 } }] }],
        ['a missing name', { players: [{ ...steve, name: undefined }] }],
        ['an incomplete rotation', { players: [{ ...steve, rotation: { yaw: 90 } }] }],
    ])('rejects %s', (_case, data) => {
        expect(v.safeParse(PlayersDataSchema, data).success).toBe(false);
    });
});
