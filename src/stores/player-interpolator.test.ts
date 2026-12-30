/**
 * Unit tests for PlayerInterpolator: continuous attraction toward the last observed
 * server position (the "attraction point" per Karamouzas §4.3). No extrapolation
 * beyond observations: the display converges to the attraction point and rests
 * there until a new sample arrives (ADR-011).
 */

import { beforeEach, describe, expect, test } from 'vitest';

import { PlayerInterpolator } from './player-interpolator.js';

// ============================================================================
// PlayerInterpolator Class (Spring-Damper)
// ============================================================================

describe('PlayerInterpolator', () => {
    let interpolator: PlayerInterpolator;

    beforeEach(() => {
        interpolator = new PlayerInterpolator();
    });

    test('returns undefined before any samples', () => {
        expect(interpolator.getDisplayPosition(1000)).toBeUndefined();
    });

    test('returns exact position after first sample', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 0 });
        const pos = interpolator.getDisplayPosition(0);
        expect(pos).toEqual({ x: 100, y: 64, z: 200, yaw: undefined });
    });

    test('transitions to tracking phase after second sample', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 0 });
        interpolator.pushSample({ x: 104, y: 64, z: 200, timestamp: 1000 });
        expect(interpolator.phase).toBe('tracking');
    });

    test('spring pulls display toward attraction point', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 0 });
        interpolator.pushSample({ x: 104, y: 64, z: 200, timestamp: 1000 });

        // Simulate a frame 100ms after second sample
        const pos = interpolator.getDisplayPosition(1100);
        expect(pos).toBeDefined();
        // Display should move toward attraction point (104)
        expect(pos!.x).toBeGreaterThan(100);
    });

    test('converges to attraction point over multiple frames', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 0 });
        interpolator.pushSample({ x: 104, y: 64, z: 200, timestamp: 1000 });

        // Simulate 60 frames at 60fps (~960ms)
        let pos;
        for (let index = 1; index <= 60; index++) {
            pos = interpolator.getDisplayPosition(1000 + index * 16);
        }

        expect(pos).toBeDefined();
        if (pos === undefined) { throw new Error('Expected a display position'); }
        // Attraction point = 104 (last observation, no extrapolation).
        // After ~960ms, critically damped spring (ωn=5) is ~98% converged.
        expect(pos.x).toBeCloseTo(104, 0);
    });

    test('no position jumps between consecutive frames', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 0 });
        interpolator.pushSample({ x: 104, y: 64, z: 200, yaw: 270, timestamp: 1000 });

        // Get positions at two consecutive frames
        const pos1 = interpolator.getDisplayPosition(1100);
        const pos2 = interpolator.getDisplayPosition(1116);

        expect(pos1).toBeDefined();
        expect(pos2).toBeDefined();

        // The positions should be very close — no visible jump
        const dx = Math.abs(pos2!.x - pos1!.x);
        const dz = Math.abs(pos2!.z - pos1!.z);
        expect(dx).toBeLessThan(1);
        expect(dz).toBeLessThan(1);
    });

    test('handles new sample arriving smoothly (no phase transition jump)', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 0 });
        interpolator.pushSample({ x: 104, y: 64, z: 200, yaw: 270, timestamp: 1000 });

        // Get position just before third sample
        const posBefore = interpolator.getDisplayPosition(1999);

        // Third sample arrives
        interpolator.pushSample({ x: 108, y: 64, z: 200, yaw: 270, timestamp: 2000 });

        // Get position just after
        const posAfter = interpolator.getDisplayPosition(2001);

        expect(posBefore).toBeDefined();
        expect(posAfter).toBeDefined();

        // Should be very close — spring state carries over, no jump
        const dx = Math.abs(posAfter!.x - posBefore!.x);
        expect(dx).toBeLessThan(1);
    });

    test('stationary player stays at last position', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 0 });
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 1000 });

        // Zero velocity → target doesn't move → spring settles at 100
        // Simulate several frames
        let pos;
        for (let index = 1; index <= 30; index++) {
            pos = interpolator.getDisplayPosition(1000 + index * 16);
        }
        expect(pos).toBeDefined();
        if (pos === undefined) { throw new Error('Expected a display position'); }
        expect(pos.x).toBeCloseTo(100, 0);
        expect(pos.z).toBeCloseTo(200, 0);
    });

    test('rejects teleport velocity and snaps when distance exceeds threshold', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 0 });
        // Teleport: 1000 blocks in 1 second
        interpolator.pushSample({ x: 1100, y: 64, z: 200, timestamp: 1000 });

        // Display should snap near 1100 (teleport snap)
        const pos = interpolator.getDisplayPosition(1016);
        expect(pos).toBeDefined();
        expect(pos!.x).toBeCloseTo(1100, 0);
    });

    test('reset clears all state', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 0 });
        interpolator.pushSample({ x: 104, y: 64, z: 200, timestamp: 1000 });
        interpolator.reset();

        expect(interpolator.getDisplayPosition(1500)).toBeUndefined();
        expect(interpolator.phase).toBe('idle');
        expect(interpolator.lastConfirmedPosition).toBeUndefined();
        expect(interpolator.yaw).toBeUndefined();
    });

    test('lastConfirmedPosition returns authoritative position', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, yaw: 90, timestamp: 500 });
        interpolator.pushSample({ x: 104, y: 64, z: 200, yaw: 270, timestamp: 1500 });

        const confirmed = interpolator.lastConfirmedPosition;
        expect(confirmed).toBeDefined();
        expect(confirmed!.x).toBe(104);
        expect(confirmed!.z).toBe(200);
        expect(confirmed!.yaw).toBe(270);
    });

    test('velocity is estimated from samples', () => {
        interpolator.pushSample({ x: 0, y: 64, z: 0, timestamp: 0 });
        interpolator.pushSample({ x: 4, y: 64, z: 0, timestamp: 1000 });

        expect(interpolator.velocity.vx).toBeCloseTo(0.004);
        expect(interpolator.velocity.vz).toBeCloseTo(0);
    });

    test('handles three sequential samples with direction change', () => {
        // Moving east, then turns north
        interpolator.pushSample({ x: 0, y: 64, z: 0, timestamp: 0 });
        interpolator.pushSample({ x: 4, y: 64, z: 0, yaw: 270, timestamp: 1000 });

        // Pump frames to let spring catch up toward x=4
        for (let index = 1; index <= 60; index++) {
            interpolator.getDisplayPosition(1000 + index * 16);
        }

        interpolator.pushSample({ x: 4, y: 64, z: -4, yaw: 180, timestamp: 2000 });

        // Velocity should now be northward (0, -4 blocks/sec)
        expect(interpolator.velocity.vx).toBeCloseTo(0);
        expect(interpolator.velocity.vz).toBeCloseTo(-0.004);

        // After more frames, display should converge toward attraction point z=-4
        let pos;
        for (let index = 1; index <= 60; index++) {
            pos = interpolator.getDisplayPosition(2000 + index * 16);
        }
        expect(pos).toBeDefined();
        if (pos === undefined) { throw new Error('Expected a display position'); }
        // Attraction point is z=-4. Display converges to it (no extrapolation beyond).
        expect(pos.z).toBeCloseTo(-4, 0);
    });

    test('interpolates Y coordinate smoothly', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 0 });
        interpolator.pushSample({ x: 104, y: 128, z: 200, timestamp: 1000 });

        // Shortly after second sample, Y should start moving toward 128
        const pos = interpolator.getDisplayPosition(1100);
        expect(pos).toBeDefined();
        expect(pos!.y).toBeGreaterThanOrEqual(64);
        expect(pos!.y).toBeLessThanOrEqual(128);
    });

    test('interpolates yaw via shortest path', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, yaw: 350, timestamp: 0 });
        interpolator.pushSample({ x: 104, y: 64, z: 200, yaw: 10, timestamp: 1000 });

        // Shortly after: yaw should be interpolating 350 → 10 via 0
        const pos = interpolator.getDisplayPosition(1100);
        expect(pos).toBeDefined();
        expect(pos!.yaw).toBeDefined();
        // Should be near 0 (between 350 and 10 via shortest path)
        const yaw = pos!.yaw!;
        expect(yaw >= 350 || yaw <= 10).toBe(true);
    });

    test('Y converges to sample value after many frames', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 0 });
        interpolator.pushSample({ x: 104, y: 100, z: 200, yaw: 270, timestamp: 1000 });

        // Many frames later, Y should be near 100
        let pos;
        for (let index = 1; index <= 60; index++) {
            pos = interpolator.getDisplayPosition(1000 + index * 16);
        }
        expect(pos).toBeDefined();
        if (pos === undefined) { throw new Error('Expected a display position'); }
        expect(pos.y).toBeCloseTo(100, 0);
    });

    test('freezes after MAX_TRACKING_MS without new sample', () => {
        interpolator.pushSample({ x: 100, y: 64, z: 200, timestamp: 0 });
        interpolator.pushSample({ x: 104, y: 64, z: 200, yaw: 270, timestamp: 1000 });

        // Pump frames up to 3s
        for (let index = 1; index <= 180; index++) {
            interpolator.getDisplayPosition(1000 + index * 16);
        }

        // Way past MAX_TRACKING_MS — position should freeze
        const pos1 = interpolator.getDisplayPosition(5000);
        const pos2 = interpolator.getDisplayPosition(10_000);
        expect(pos1!.x).toBeCloseTo(pos2!.x, 1);
        expect(pos1!.z).toBeCloseTo(pos2!.z, 1);
    });

    // ====================================================================
    // Overshoot Prevention (critical damping, no extrapolation)
    // ====================================================================

    test('no overshoot when player stops suddenly', () => {
        // Player walks east at 4 blocks/s for 3 samples, then stops
        interpolator.pushSample({ x: 0, y: 64, z: 0, timestamp: 0 });
        interpolator.pushSample({ x: 4, y: 64, z: 0, timestamp: 1000 });

        // Pump frames for 1s (spring converges toward attraction point x=4)
        for (let index = 1; index <= 60; index++) {
            interpolator.getDisplayPosition(1000 + index * 16);
        }

        interpolator.pushSample({ x: 8, y: 64, z: 0, timestamp: 2000 });

        // Pump frames for 1s (spring converges toward attraction point x=8)
        for (let index = 1; index <= 60; index++) {
            interpolator.getDisplayPosition(2000 + index * 16);
        }

        // Player STOPS at x=8
        interpolator.pushSample({ x: 8, y: 64, z: 0, timestamp: 3000 });

        // Track max X after the stop
        let maxX = 0;
        for (let index = 1; index <= 120; index++) {
            const pos = interpolator.getDisplayPosition(3000 + index * 16);
            if (pos) { maxX = Math.max(maxX, pos.x); }
        }

        // Display should not overshoot past 8 by more than 1 block
        expect(maxX).toBeLessThan(9);
    });

    test('no overshoot when player reverses direction', () => {
        // Player walks east then reverses to west
        interpolator.pushSample({ x: 0, y: 64, z: 0, timestamp: 0 });
        interpolator.pushSample({ x: 4, y: 64, z: 0, timestamp: 1000 });

        // Pump frames
        for (let index = 1; index <= 60; index++) {
            interpolator.getDisplayPosition(1000 + index * 16);
        }

        // Player reverses — now at x=0 (went back 4 blocks)
        interpolator.pushSample({ x: 0, y: 64, z: 0, timestamp: 2000 });

        // The display should not continue east significantly
        let maxX = 0;
        for (let index = 1; index <= 120; index++) {
            const pos = interpolator.getDisplayPosition(2000 + index * 16);
            if (pos) { maxX = Math.max(maxX, pos.x); }
        }

        // Should not overshoot east by more than 2 blocks from the reversal point (0)
        // (display was somewhere in [0,4] range before reversal)
        expect(maxX).toBeLessThan(6);
    });

    test('spring converges back when display is ahead of attraction point', () => {
        interpolator.pushSample({ x: 0, y: 64, z: 0, timestamp: 0 });
        interpolator.pushSample({ x: 8, y: 64, z: 0, timestamp: 1000 });

        // Pump frames so display converges toward x=8
        for (let index = 1; index <= 60; index++) {
            interpolator.getDisplayPosition(1000 + index * 16);
        }

        // Player moves back — new attraction point is x=4
        interpolator.pushSample({ x: 4, y: 64, z: 0, timestamp: 2000 });

        // Get position right after — spring should pull display back toward 4
        const pos1 = interpolator.getDisplayPosition(2016);
        const pos2 = interpolator.getDisplayPosition(2032);

        expect(pos1).toBeDefined();
        expect(pos2).toBeDefined();

        // pos2.x should be closer to 4 than pos1.x (moving toward attraction point)
        const distance1 = Math.abs(pos1!.x - 4);
        const distance2 = Math.abs(pos2!.x - 4);
        expect(distance2).toBeLessThanOrEqual(distance1);
    });

    test('handles polling sync mismatch gracefully', () => {
        // Simulate server publishing at t=0,1000,2000 but client polling
        // at t=300,1200,2100 (300ms offset, irregular intervals)
        interpolator.pushSample({ x: 0, y: 64, z: 0, timestamp: 300 });
        interpolator.pushSample({ x: 4, y: 64, z: 0, timestamp: 1200 });

        // Pump frames
        for (let index = 1; index <= 55; index++) {
            interpolator.getDisplayPosition(1200 + index * 16);
        }

        interpolator.pushSample({ x: 8, y: 64, z: 0, timestamp: 2100 });

        // Pump frames
        for (let index = 1; index <= 55; index++) {
            interpolator.getDisplayPosition(2100 + index * 16);
        }

        // Player stops — next poll at irregular interval
        interpolator.pushSample({ x: 8, y: 64, z: 0, timestamp: 3050 });

        let maxX = 0;
        for (let index = 1; index <= 120; index++) {
            const pos = interpolator.getDisplayPosition(3050 + index * 16);
            if (pos) { maxX = Math.max(maxX, pos.x); }
        }

        // Even with irregular polling, no significant overshoot
        expect(maxX).toBeLessThan(9);
    });

    test('game-mod samples use a stiffer spring with lower lag and no overshoot', () => {
        const mapServer = new PlayerInterpolator();
        const gameTracker = new PlayerInterpolator();

        mapServer.pushSample({ x: 0, y: 64, z: 0, timestamp: 0 });
        mapServer.pushSample({ x: 10, y: 64, z: 0, timestamp: 250 });

        gameTracker.pushSample({ x: 0, y: 64, z: 0, timestamp: 0, inGame: true });
        gameTracker.pushSample({ x: 10, y: 64, z: 0, timestamp: 250, inGame: true });

        let mapPos;
        let gamePos;
        let gameMaxX = 0;
        // 25 frames × 16ms = 400ms
        for (let index = 1; index <= 25; index++) {
            const now = 250 + index * 16;
            mapPos = mapServer.getDisplayPosition(now);
            gamePos = gameTracker.getDisplayPosition(now);
            if (gamePos) { gameMaxX = Math.max(gameMaxX, gamePos.x); }
        }

        expect(gamePos).toBeDefined();
        expect(mapPos).toBeDefined();
        if (gamePos === undefined || mapPos === undefined) { throw new Error('Expected display positions'); }
        // After 400ms, the 4 Hz mod spring is ~95% converged while the 1 Hz map-server spring is still ~60%
        expect(gamePos.x).toBeGreaterThan(9.4);
        expect(gamePos.x).toBeGreaterThan(mapPos.x + 2);
        expect(gameMaxX).toBeLessThan(10.1);
    });
});
