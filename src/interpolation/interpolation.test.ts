/**
 * Unit tests for the spring-damper maths of player position interpolation (ADR-011).
 */

import { describe, expect, test } from 'vitest';

import { estimateVelocity, GAME_SPRING_DAMPING, GAME_SPRING_STIFFNESS, lerpAngle, SPRING_DAMPING, SPRING_STIFFNESS, type SpringConfig, springStep } from './interpolation.js';

// ============================================================================
// Pure Math Functions
// ============================================================================

describe('estimateVelocity', () => {
    test('calculates velocity from two positions', () => {
        const v = estimateVelocity({ x: 0, z: 0 }, { x: 4, z: 0 }, 1000);
        expect(v.vx).toBeCloseTo(0.004);
        expect(v.vz).toBeCloseTo(0);
    });

    test('calculates diagonal velocity', () => {
        const v = estimateVelocity({ x: 0, z: 0 }, { x: 3, z: 4 }, 1000);
        expect(v.vx).toBeCloseTo(0.003);
        expect(v.vz).toBeCloseTo(0.004);
    });

    test('returns zero velocity for zero time delta', () => {
        const v = estimateVelocity({ x: 0, z: 0 }, { x: 10, z: 10 }, 0);
        expect(v.vx).toBe(0);
        expect(v.vz).toBe(0);
    });

    test('returns zero velocity for negative time delta', () => {
        const v = estimateVelocity({ x: 0, z: 0 }, { x: 10, z: 10 }, -100);
        expect(v.vx).toBe(0);
        expect(v.vz).toBe(0);
    });

    test('rejects implausible speed (teleport)', () => {
        // 1000 blocks in 1 second = way above max speed
        const v = estimateVelocity({ x: 0, z: 0 }, { x: 1000, z: 0 }, 1000);
        expect(v.vx).toBe(0);
        expect(v.vz).toBe(0);
    });

    test('accepts sprinting speed (~6 blocks/sec)', () => {
        const v = estimateVelocity({ x: 0, z: 0 }, { x: 6, z: 0 }, 1000);
        expect(v.vx).toBeCloseTo(0.006);
        expect(v.vz).toBeCloseTo(0);
    });

    test('stationary player returns zero velocity', () => {
        const v = estimateVelocity({ x: 100, z: 200 }, { x: 100, z: 200 }, 1000);
        expect(v.vx).toBe(0);
        expect(v.vz).toBe(0);
    });
});

describe('springStep', () => {
    const defaultConfig: SpringConfig = { stiffness: SPRING_STIFFNESS, damping: SPRING_DAMPING, dtMs: 16 };

    test('zero displacement and zero velocity returns same position', () => {
        const result = springStep(
            { x: 5, z: 10 }, { x: 5, z: 10 },
            { vx: 0, vz: 0 }, defaultConfig
        );
        expect(result.position.x).toBeCloseTo(5);
        expect(result.position.z).toBeCloseTo(10);
        expect(result.velocity.vx).toBeCloseTo(0);
        expect(result.velocity.vz).toBeCloseTo(0);
    });

    test('pulls display toward target', () => {
        const result = springStep(
            { x: 0, z: 0 }, { x: 10, z: 0 },
            { vx: 0, vz: 0 }, defaultConfig
        );
        expect(result.position.x).toBeGreaterThan(0);
        expect(result.velocity.vx).toBeGreaterThan(0);
    });

    test('pulls in both axes diagonally', () => {
        const result = springStep(
            { x: 0, z: 0 }, { x: 10, z: 20 },
            { vx: 0, vz: 0 }, defaultConfig
        );
        expect(result.position.x).toBeGreaterThan(0);
        expect(result.position.z).toBeGreaterThan(0);
        // Z displacement is double X displacement → proportional pull
        expect(result.position.z / result.position.x).toBeCloseTo(2, 0);
    });

    test('converges to target after many steps', () => {
        let pos = { x: 0, z: 0 };
        let vel = { vx: 0, vz: 0 };
        const target = { x: 10, z: 5 };

        // 120 steps × 16ms ≈ 1.9 seconds (critically damped settling time ~0.8s)
        for (let index = 0; index < 120; index++) {
            const result = springStep(pos, target, vel, defaultConfig);
            pos = result.position;
            vel = result.velocity;
        }

        expect(pos.x).toBeCloseTo(10, 0);
        expect(pos.z).toBeCloseTo(5, 0);
    });

    test('damping prevents oscillation (critically damped)', () => {
        // Track X position over time — critically damped (ζ=1.0) should not overshoot
        // Semi-implicit Euler may introduce tiny numerical overshoot (<1%)
        let pos = { x: 0, z: 0 };
        let vel = { vx: 0, vz: 0 };
        const target = { x: 10, z: 0 };
        let maxX = 0;

        for (let index = 0; index < 120; index++) {
            const result = springStep(pos, target, vel, defaultConfig);
            pos = result.position;
            vel = result.velocity;
            maxX = Math.max(maxX, pos.x);
        }

        // Critically damped: no oscillatory overshoot (allow <1% for numerics)
        expect(maxX).toBeLessThan(10.1);
        // Should converge close to target
        expect(pos.x).toBeCloseTo(10, 0);
    });

    test('zero dt returns unchanged position and velocity', () => {
        const result = springStep(
            { x: 0, z: 0 }, { x: 10, z: 0 },
            { vx: 0.005, vz: 0 }, { stiffness: SPRING_STIFFNESS, damping: SPRING_DAMPING, dtMs: 0 }
        );
        expect(result.position.x).toBe(0);
        expect(result.position.z).toBe(0);
        expect(result.velocity.vx).toBe(0.005);
    });

    test('large dt is clamped to prevent instability', () => {
        // 5000ms dt should be clamped to MAX_STEP_MS (100ms)
        const resultLarge = springStep(
            { x: 0, z: 0 }, { x: 10, z: 0 },
            { vx: 0, vz: 0 }, { stiffness: SPRING_STIFFNESS, damping: SPRING_DAMPING, dtMs: 5000 }
        );
        const resultClamped = springStep(
            { x: 0, z: 0 }, { x: 10, z: 0 },
            { vx: 0, vz: 0 }, { stiffness: SPRING_STIFFNESS, damping: SPRING_DAMPING, dtMs: 100 }
        );
        expect(resultLarge.position.x).toBeCloseTo(resultClamped.position.x);
        expect(resultLarge.velocity.vx).toBeCloseTo(resultClamped.velocity.vx);
    });

    test('higher stiffness produces stronger pull', () => {
        const weak = springStep(
            { x: 0, z: 0 }, { x: 10, z: 0 },
            { vx: 0, vz: 0 }, { stiffness: 10, damping: 6, dtMs: 16 }
        );
        const strong = springStep(
            { x: 0, z: 0 }, { x: 10, z: 0 },
            { vx: 0, vz: 0 }, { stiffness: 50, damping: 14, dtMs: 16 }
        );
        expect(strong.position.x).toBeGreaterThan(weak.position.x);
    });

    test('game-mod spring stays stable and overshoot-free even on large frame gaps', () => {
        let pos = { x: 0, z: 0 };
        let vel = { vx: 0, vz: 0 };
        const target = { x: 10, z: 0 };
        let maxX = 0;

        for (let index = 0; index < 15; index++) {
            const result = springStep(pos, target, vel, { stiffness: GAME_SPRING_STIFFNESS, damping: GAME_SPRING_DAMPING, dtMs: 100 });
            pos = result.position;
            vel = result.velocity;
            maxX = Math.max(maxX, pos.x);
        }

        expect(maxX).toBeLessThan(10.1);
        expect(pos.x).toBeCloseTo(10, 1);
    });

    test('existing velocity toward target adds to spring pull', () => {
        const withVel = springStep(
            { x: 0, z: 0 }, { x: 10, z: 0 },
            { vx: 0.005, vz: 0 }, defaultConfig
        );
        const noVel = springStep(
            { x: 0, z: 0 }, { x: 10, z: 0 },
            { vx: 0, vz: 0 }, defaultConfig
        );
        expect(withVel.position.x).toBeGreaterThan(noVel.position.x);
    });
});

describe('lerpAngle', () => {
    test('t=0 returns from angle', () => {
        expect(lerpAngle(30, 90, 0)).toBeCloseTo(30);
    });

    test('t=1 returns to angle', () => {
        expect(lerpAngle(30, 90, 1)).toBeCloseTo(90);
    });

    test('t=0.5 returns midpoint', () => {
        expect(lerpAngle(0, 90, 0.5)).toBeCloseTo(45);
    });

    test('wraps around 360 via shortest path (350 → 10)', () => {
        expect(lerpAngle(350, 10, 0.5)).toBeCloseTo(0);
    });

    test('wraps around 360 via shortest path (10 → 350)', () => {
        expect(lerpAngle(10, 350, 0.5)).toBeCloseTo(0);
    });

    test('handles identical angles', () => {
        expect(lerpAngle(90, 90, 0.5)).toBeCloseTo(90);
    });

    test('handles 180 degree difference (ambiguous, goes via 270)', () => {
        const result = lerpAngle(0, 180, 0.5);
        expect(result).toBeCloseTo(270);
    });

    test('normalizes result to [0, 360)', () => {
        const result = lerpAngle(350, 10, 1);
        expect(result).toBeGreaterThanOrEqual(0);
        expect(result).toBeLessThan(360);
    });

    test('clamps t below 0', () => {
        expect(lerpAngle(0, 90, -1)).toBeCloseTo(0);
    });

    test('clamps t above 1', () => {
        expect(lerpAngle(0, 90, 2)).toBeCloseTo(90);
    });
});
