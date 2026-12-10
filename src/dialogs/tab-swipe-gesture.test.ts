import { describe, expect, it } from 'vitest';

import { dragOffset, lockAxis, slideDirection, slideDuration, swipeTarget, swipeVelocity, TAB_SWIPE } from './tab-swipe-gesture.js';

const WIDTH = 400;
const middle = (dx: number) => ({ dx, index: 1, count: 3, width: WIDTH });

describe('lockAxis', () => {
    it('waits until the finger has moved past the slop', () => {
        expect(lockAxis(6, 6)).toBeUndefined();
        expect(lockAxis(-9, 0)).toBeUndefined();
    });

    it('locks sideways only when the movement is clearly horizontal', () => {
        expect(lockAxis(-TAB_SWIPE.SWIPE_MIN_PX, 0)).toBe('x');
        expect(lockAxis(30, 14)).toBe('x');
        expect(lockAxis(-20, -9)).toBe('x');
        expect(lockAxis(TAB_SWIPE.SWIPE_MIN_PX - 1, 0)).toBeUndefined();
    });

    it('locks vertical once the finger moved up or down past the slop first', () => {
        expect(lockAxis(2, -TAB_SWIPE.SLOP_PX)).toBe('y');
        expect(lockAxis(0, 30)).toBe('y');
        expect(lockAxis(12, 12)).toBe('y');
    });

    it('keeps a scroll that drifts sideways a scroll', () => {
        // Sideways drift before the slop decides nothing yet…
        expect(lockAxis(12, -6)).toBeUndefined();
        // …and once it moves up past the slop, a drift of 10–20 px is no swipe
        expect(lockAxis(14, -10)).toBe('y');
        expect(lockAxis(20, -10)).toBe('y');
        expect(lockAxis(20, 11)).toBe('y');
    });
});

describe('dragOffset', () => {
    it('follows the finger towards a tab', () => {
        expect(dragOffset(middle(-120))).toBe(-120);
        expect(dragOffset(middle(80))).toBe(80);
    });

    it('resists past the first and the last tab', () => {
        expect(dragOffset({ dx: 100, index: 0, count: 3, width: WIDTH })).toBeCloseTo(100 * TAB_SWIPE.EDGE_RESISTANCE);
        expect(dragOffset({ dx: -100, index: 2, count: 3, width: WIDTH })).toBeCloseTo(-100 * TAB_SWIPE.EDGE_RESISTANCE);
        expect(dragOffset({ dx: -100, index: 0, count: 3, width: WIDTH })).toBe(-100);
    });

    it('never moves the panel more than its width', () => {
        expect(dragOffset(middle(-900))).toBe(-WIDTH);
        expect(dragOffset(middle(900))).toBe(WIDTH);
    });
});

describe('swipeVelocity', () => {
    it('is the speed over the last samples', () => {
        expect(swipeVelocity([{ time: 0, x: 300 }, { time: 200, x: 250 }, { time: 250, x: 200 }, { time: 300, x: 100 }])).toBeCloseTo(-150 / 100);
    });

    it('is 0 without two samples apart in time', () => {
        expect(swipeVelocity([])).toBe(0);
        expect(swipeVelocity([{ time: 5, x: 10 }])).toBe(0);
        expect(swipeVelocity([{ time: 5, x: 10 }, { time: 5, x: 40 }])).toBe(0);
    });
});

describe('swipeTarget', () => {
    it('goes to the next tab on a swipe left and the previous one on a swipe right past a quarter of the width', () => {
        expect(swipeTarget(middle(-WIDTH / 4), 0)).toBe(2);
        expect(swipeTarget(middle(WIDTH / 4), 0)).toBe(0);
    });

    it('springs back from a short, slow swipe', () => {
        expect(swipeTarget(middle(-WIDTH / 4 + 1), 0)).toBe(1);
        expect(swipeTarget(middle(0), 0)).toBe(1);
    });

    it('goes on a quick flick, once it has moved a little', () => {
        expect(swipeTarget(middle(-TAB_SWIPE.FLICK_MIN_PX), -TAB_SWIPE.FLICK_SPEED)).toBe(2);
        expect(swipeTarget(middle(TAB_SWIPE.FLICK_MIN_PX - 1), 2)).toBe(1);
    });

    it('stays on a flick back, however far the swipe went', () => {
        expect(swipeTarget(middle(-WIDTH / 2), 1)).toBe(1);
    });

    it('stays where there is no tab that way', () => {
        expect(swipeTarget({ dx: WIDTH, index: 0, count: 3, width: WIDTH }, 2)).toBe(0);
        expect(swipeTarget({ dx: -WIDTH, index: 2, count: 3, width: WIDTH }, -2)).toBe(2);
    });
});

describe('slideDirection', () => {
    it('brings a later tab in from the right and an earlier one from the left', () => {
        expect(slideDirection(0, 2)).toBe(1);
        expect(slideDirection(2, 1)).toBe(-1);
    });
});

describe('slideDuration', () => {
    it('takes the whole time for a whole slide and less for the rest of a swipe', () => {
        expect(slideDuration(WIDTH, WIDTH)).toBe(TAB_SWIPE.SLIDE_MS);
        expect(slideDuration(-WIDTH * 0.75, WIDTH)).toBe(TAB_SWIPE.SLIDE_MS * 0.75);
        expect(slideDuration(10, WIDTH)).toBe(TAB_SWIPE.MIN_SLIDE_MS);
        expect(slideDuration(10, 0)).toBe(TAB_SWIPE.MIN_SLIDE_MS);
    });
});
