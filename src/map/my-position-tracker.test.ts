/**
 * Unit tests for following "me" in the player feed (src/map/my-position-tracker.ts)
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { KnownPosition } from '../search/nearby.js';
import { createMyPositionTracker, decidePositionUpdate, findPlayerPosition } from './my-position-tracker.js';
import type { PlayerFeed, PlayerListener } from './player-feed.js';
import type { Player } from './player-schema.js';

const THROTTLE = { updateMs: 5000, minMoveBlocks: 16 };

const player = (name: string, x: number, z: number, world = 'World'): Player => ({
    name, world, uuid: name, foreign: world.includes('nether'), position: { x, z, y: 64 },
});

const at = (x: number, z: number, world = 'overworld'): KnownPosition => ({ x, z, world, at: 0 });

describe('decidePositionUpdate', () => {
    test('the first position and a change of world go at once', () => {
        expect(decidePositionUpdate(undefined, at(0, 0), 0, THROTTLE)).toBe('now');
        expect(decidePositionUpdate(at(0, 0), at(0, 0, 'the_nether'), 0, THROTTLE)).toBe('now');
    });

    test('small moves are skipped and bigger ones wait for the interval', () => {
        expect(decidePositionUpdate(at(0, 0), at(10, 10), 60_000, THROTTLE)).toBe('skip');
        expect(decidePositionUpdate(at(0, 0), at(20, 0), 1000, THROTTLE)).toBe('later');
        expect(decidePositionUpdate(at(0, 0), at(20, 0), 5000, THROTTLE)).toBe('now');
    });

    test('the game mod starting or stopping to report the player goes at once, even without a move', () => {
        expect(decidePositionUpdate(at(0, 0), { ...at(0, 0), inGame: true }, 0, THROTTLE)).toBe('now');
        expect(decidePositionUpdate({ ...at(0, 0), inGame: true }, at(1, 0), 0, THROTTLE)).toBe('now');
    });

    test('Nether moves count in overworld blocks', () => {
        expect(decidePositionUpdate(at(0, 0, 'the_nether'), at(3, 0, 'the_nether'), 5000, THROTTLE)).toBe('now');
    });
});

describe('findPlayerPosition', () => {
    test('finds the player by name, whatever the case, with their world', () => {
        expect(findPlayerPosition([player('Alex', 1, 2), player('Steve', 30, 40, 'World_nether')], ' steve ', 7))
            .toEqual({ x: 30, z: 40, world: 'the_nether', at: 7 });
        expect(findPlayerPosition([player('Alex', 1, 2)], 'Steve', 7)).toBeUndefined();
        expect(findPlayerPosition([{ ...player('Steve', 1, 2), game: {} }], 'Steve', 7)).toEqual({ x: 1, z: 2, world: 'overworld', at: 7, inGame: true });
        expect(findPlayerPosition([player('Alex', 1, 2)], '', 7)).toBeUndefined();
    });
});

describe('createMyPositionTracker', () => {
    let listener: PlayerListener | undefined;
    const unsubscribe = vi.fn();
    const feed: PlayerFeed = {
        subscribe: (callback) => {
            listener = callback;
            return unsubscribe;
        },
        mode: () => 'stream',
    };
    const online = vi.fn<(position: KnownPosition) => void>();
    const offline = vi.fn();
    const inEnd = vi.fn();
    let name = 'Steve';

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(0);
        online.mockClear();
        offline.mockClear();
        inEnd.mockClear();
        unsubscribe.mockClear();
        name = 'Steve';
    });
    afterEach(() => { vi.useRealTimers(); });

    const send = (...players: Player[]): void => { listener?.(players); };
    const start = () => createMyPositionTracker({ feed, getName: () => name, sink: { online, offline, inEnd }, throttle: THROTTLE });

    test('hands on the first position at once, then at most one per interval, the latest when it is up', () => {
        const tracker = start();
        send(player('Steve', 0, 0));
        expect(online).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(1000);
        send(player('Steve', 20, 0));
        vi.advanceTimersByTime(1000);
        send(player('Steve', 40, 0));
        expect(online).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(3000);
        expect(online).toHaveBeenCalledTimes(2);
        expect(online).toHaveBeenLastCalledWith({ x: 40, z: 0, world: 'overworld', at: 2000 });
        tracker.stop();
        expect(unsubscribe).toHaveBeenCalledOnce();
    });

    test('says once when the player is not online, and again when they come back', () => {
        start();
        send(player('Alex', 0, 0));
        send(player('Alex', 5, 0));
        expect(offline).toHaveBeenCalledOnce();
        send(player('Steve', 9, 9));
        expect(online).toHaveBeenCalledWith({ x: 9, z: 9, world: 'overworld', at: 0 });
    });

    test('a new name is looked for in the latest list at once', () => {
        const tracker = start();
        send(player('Alex', 3, 4));
        expect(offline).toHaveBeenCalledOnce();
        name = 'alex';
        tracker.nameChanged();
        expect(online).toHaveBeenCalledWith({ x: 3, z: 4, world: 'overworld', at: 0 });
    });

    test('a player in the End has no position, once, until they come back', () => {
        start();
        send(player('Steve', 0, 0));
        send(player('Steve', 50, 0));
        send(player('Steve', 100, 0, 'world_the_end'));
        send(player('Steve', 300, 0, 'world_the_end'));
        vi.advanceTimersByTime(10_000);
        expect(inEnd).toHaveBeenCalledOnce();
        expect(online).toHaveBeenCalledTimes(1);
        send(player('Steve', 10, 10));
        expect(online).toHaveBeenLastCalledWith({ x: 10, z: 10, world: 'overworld', at: 10_000 });
    });

    test('leaving cancels a position still waiting for the interval', () => {
        start();
        send(player('Steve', 0, 0));
        send(player('Steve', 50, 0));
        send();
        vi.advanceTimersByTime(10_000);
        expect(online).toHaveBeenCalledTimes(1);
        expect(offline).toHaveBeenCalledOnce();
    });
});
