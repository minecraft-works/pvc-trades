import { describe, expect, test } from 'vitest';

import { followScroll, TOP_BAR_STEP_PX, type TopBarState } from './top-bar.js';

const tucked: TopBarState = { travel: 0, shown: false };

/**
 * The bar after a series of scrolls
 * @param deltas - Each scroll, in pixels: up is negative
 * @param from - Where it starts
 * @returns Where it ends
 */
function scroll(deltas: readonly number[], from = tucked): TopBarState {
    let state = from;
    for (const delta of deltas) { state = followScroll(state, delta); }
    return state;
}

describe('followScroll', () => {
    test('a few pixels up show the bar, as many down tuck it away', () => {
        expect(scroll([-TOP_BAR_STEP_PX]).shown).toBe(true);
        expect(scroll([-TOP_BAR_STEP_PX, TOP_BAR_STEP_PX]).shown).toBe(false);
    });

    test('small steps the same way add up', () => {
        expect(scroll([-3, -3]).shown).toBe(false);
        expect(scroll([-3, -3, -3]).shown).toBe(true);
    });

    test('a finger\'s jitter changes nothing: turning starts counting again', () => {
        const shown = scroll([-20]);
        expect(scroll([5, -2, 5, -2, 5], shown).shown).toBe(true);
        expect(scroll([-5, 2, -5, 2, -5]).shown).toBe(false);
    });

    test('a scroll that stays put keeps the bar as it is', () => {
        expect(scroll([-20, 0]).shown).toBe(true);
        expect(scroll([20, 0], scroll([-20])).shown).toBe(false);
    });

    test('a scroll the page made as it changed size neither tucks nor shows the bar, and the count starts again', () => {
        const shown = scroll([-20]);
        expect(followScroll(shown, 1600, true)).toEqual({ travel: 0, shown: true });
        expect(followScroll(tucked, -1600, true)).toEqual({ travel: 0, shown: false });
        expect(followScroll(followScroll({ travel: -5, shown: false }, 300, true), -5).shown).toBe(false);
    });
});
