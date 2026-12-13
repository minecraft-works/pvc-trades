import { describe, expect, test } from 'vitest';

import { MINECRAFT_CHAT_MAX_LENGTH } from '../constants/game.js';
import { describeCopiedRoute, formatRouteChat, formatRouteCoordinates, type RouteTextStop } from './route-text.js';

const stop = (trade: Partial<RouteTextStop['trade']>, quantity = 1): RouteTextStop => ({
    quantity,
    trade: {
        resultName: 'Diamond', resultAmount: 1, item1: { type: 'EMERALD', name: '', amount: 8 },
        shopName: 'Gem Corner', shopOwner: 'Valeria', x: 120, y: 64, z: -300, world: 'World', ...trade,
    },
});

const elytra = stop({ resultName: 'Elytra', item1: { type: 'DIAMOND_BLOCK', name: '', amount: 12 }, shopName: 'enchant', shopOwner: 'xNightyy', x: -444, z: 456 });
const blazeRods = stop({
    resultName: 'Blaze Rod', resultAmount: 16, item1: { type: 'EMERALD', name: '', amount: 4 }, item2: { type: 'BOOK', name: '', amount: 1 },
    shopName: 'Nether Coords Shop', shopOwner: 'NetherOwner', x: 100, y: 70, z: 50, world: 'World_nether',
}, 3);

describe('formatRouteCoordinates', () => {
    test('lists one numbered stop per line in route order, give → get in all', () => {
        expect(formatRouteCoordinates([elytra, blazeRods]).split('\n')).toEqual([
            '1. 12× Diamond block → 1× Elytra — enchant (xNightyy): -444 64 456 overworld (nether -55 57)',
            '2. 12× Emerald + 3× Book → 48× Blaze Rod — Nether Coords Shop (NetherOwner): 100 70 50 nether (overworld 800 400)',
        ]);
    });

    test('names the shop by what is known of it', () => {
        expect(formatRouteCoordinates([stop({ shopName: undefined })])).toBe('1. 8× Emerald → 1× Diamond — Valeria: 120 64 -300 overworld (nether 15 -37)');
        expect(formatRouteCoordinates([stop({ shopOwner: undefined })])).toBe('1. 8× Emerald → 1× Diamond — Gem Corner: 120 64 -300 overworld (nether 15 -37)');
        expect(formatRouteCoordinates([stop({ shopName: undefined, shopOwner: undefined })])).toBe('1. 8× Emerald → 1× Diamond: 120 64 -300 overworld (nether 15 -37)');
    });

    test('gives End stops no other world', () => {
        expect(formatRouteCoordinates([stop({ world: 'World_the_end' })])).toBe('1. 8× Emerald → 1× Diamond — Gem Corner (Valeria): 120 64 -300 end');
    });

    test('is empty without stops', () => {
        expect(formatRouteCoordinates([])).toBe('');
    });
});

describe('formatRouteChat', () => {
    test('names every stop in order in one line, give → get in all', () => {
        expect(formatRouteChat([elytra, blazeRods])).toEqual({
            text: 'Route: 1) 12× Diamond block → 1× Elytra from xNightyy at -444, 64, 456; 2) 12× Emerald + 3× Book → 48× Blaze Rod from NetherOwner at 100, 70, 50 in the Nether',
            stopCount: 2,
        });
    });

    test('names the shop when the owner is unknown', () => {
        expect(formatRouteChat([stop({ shopOwner: undefined })]).text).toBe('Route: 1) 8× Emerald → 1× Diamond from Gem Corner at 120, 64, -300');
        expect(formatRouteChat([stop({ shopName: undefined, shopOwner: undefined })]).text).toBe('Route: 1) 8× Emerald → 1× Diamond at 120, 64, -300');
    });

    test('fits the chat line, counting the stops that do not fit', () => {
        const stops = Array.from({ length: 12 }, (_, index) => stop({ x: index * 1000 }));
        const { text, stopCount } = formatRouteChat(stops);
        expect(text.length).toBeLessThanOrEqual(MINECRAFT_CHAT_MAX_LENGTH);
        expect(stopCount).toBeLessThan(12);
        expect(text).toMatch(new RegExp(String.raw`; ${stopCount}\) [^;]+; \+${12 - stopCount} more$`));
        expect(text).not.toContain(`${stopCount + 1})`);
    });

    test('uses all of the room it has', () => {
        const stops = [stop({}), stop({})];
        const full = formatRouteChat(stops).text;
        expect(formatRouteChat(stops, full.length)).toEqual({ text: full, stopCount: 2 });
        expect(formatRouteChat(stops, full.length - 1).stopCount).toBe(1);
    });

    test('cuts a first stop that alone is too long', () => {
        const stops = [stop({ resultName: 'X'.repeat(300) }), stop({})];
        const { text, stopCount } = formatRouteChat(stops);
        expect(text).toHaveLength(MINECRAFT_CHAT_MAX_LENGTH);
        expect(text).toMatch(/^Route: 1\) 8× Emerald → 1× X+…; \+1 more$/);
        expect(stopCount).toBe(1);
    });

    test('is empty without stops', () => {
        expect(formatRouteChat([])).toEqual({ text: '', stopCount: 0 });
    });
});

describe('describeCopiedRoute', () => {
    test('counts the stops', () => {
        expect(describeCopiedRoute({ copied: 3, remaining: 3, skippedCompleted: false })).toBe('Copied 3 stops');
        expect(describeCopiedRoute({ copied: 1, remaining: 1, skippedCompleted: false })).toBe('Copied 1 stop');
    });

    test('says completed stops were left out', () => {
        expect(describeCopiedRoute({ copied: 2, remaining: 2, skippedCompleted: true })).toBe('Copied 2 remaining stops');
        expect(describeCopiedRoute({ copied: 1, remaining: 1, skippedCompleted: true })).toBe('Copied 1 remaining stop');
    });

    test('says when the chat message could not hold every stop', () => {
        expect(describeCopiedRoute({ copied: 5, remaining: 8, skippedCompleted: true }))
            .toBe(`Copied 5 of 8 remaining stops: a chat message holds ${MINECRAFT_CHAT_MAX_LENGTH} characters`);
    });
});
