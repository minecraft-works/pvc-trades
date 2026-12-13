/**
 * Pure decisions of the tab swipe (dialogs/tab-swipe.ts, ADR-036): when a
 * touch is a sideways swipe, how far the panel follows the finger, whether
 * letting go changes the tab, and how the slide moves. Distances are CSS
 * pixels, times milliseconds; a negative offset moves the panel left (on to
 * the next tab).
 *
 * @module dialogs/tab-swipe-gesture
 */

/** Thresholds of the swipe and the slide; here rather than in src/constants/thresholds.ts so they stay out of the initial chunk */
export const TAB_SWIPE = {
    /** A finger that moves this far up or down before the gesture is a swipe scrolls, for the rest of the gesture */
    SLOP_PX: 10,
    /** A swipe moves at least this far sideways… */
    SWIPE_MIN_PX: 16,
    /** …and more than this many times as far as up or down (within about 27° of horizontal) */
    AXIS_RATIO: 2,
    /** Letting go past this share of the panel's width changes the tab */
    COMMIT_SHARE: 0.25,
    /** A flick this fast (px per ms) changes the tab whatever the distance… */
    FLICK_SPEED: 0.4,
    /** …once it has moved this far */
    FLICK_MIN_PX: 30,
    /** Share of the finger's movement the panel follows where there is no tab to go to */
    EDGE_RESISTANCE: 0.3,
    /** The speed is measured over the last this many milliseconds */
    VELOCITY_WINDOW_MS: 100,
    /** A whole slide from one tab to the next */
    SLIDE_MS: 200,
    /** The shortest slide, for the rest of a swipe that was nearly there */
    MIN_SLIDE_MS: 120,
} as const;

/** The axis a gesture moves along */
export type SwipeAxis = 'x' | 'y';

/** Where the finger was, and when */
export interface SwipeSample {
    /** Event time (ms) */
    readonly time: number;
    /** Horizontal position (px) */
    readonly x: number;
}

/** A swipe on a dialog's tabs */
export interface SwipeState {
    /** Horizontal distance from where the finger went down (px) */
    readonly dx: number;
    /** Index of the selected tab */
    readonly index: number;
    /** Number of tabs */
    readonly count: number;
    /** Width of the panel (px) */
    readonly width: number;
}

/**
 * The axis a gesture moves along, for good once decided: sideways only when clearly so, up or down as soon as it
 * has moved past the slop that way without being clearly sideways. A scroll that drifts sideways at first stays a
 * scroll.
 * @param dx - Horizontal distance moved (px)
 * @param dy - Vertical distance moved (px)
 * @returns The axis, or undefined while it is not decided yet
 */
export function lockAxis(dx: number, dy: number): SwipeAxis | undefined {
    const [x, y] = [Math.abs(dx), Math.abs(dy)];
    if (x >= TAB_SWIPE.SWIPE_MIN_PX && x > y * TAB_SWIPE.AXIS_RATIO) { return 'x'; }
    return y >= TAB_SWIPE.SLOP_PX ? 'y' : undefined;
}

/**
 * How far the panel follows the finger: all the way towards a tab, with resistance past the first or last tab,
 * and never more than the panel's width
 * @param swipe - The swipe
 * @returns The panel's offset (px)
 */
export function dragOffset(swipe: SwipeState): number {
    const { dx, index, count, width } = swipe;
    const pastEdge = (dx > 0 && index <= 0) || (dx < 0 && index >= count - 1);
    const offset = pastEdge ? dx * TAB_SWIPE.EDGE_RESISTANCE : dx;
    return Math.max(-width, Math.min(width, offset));
}

/**
 * The finger's horizontal speed over the last few samples
 * @param samples - Samples, oldest first
 * @returns Speed in px per ms (negative: to the left), 0 without two samples apart in time
 */
export function swipeVelocity(samples: readonly SwipeSample[]): number {
    const last = samples.at(-1);
    if (!last) { return 0; }
    const first = samples.find(sample => last.time - sample.time <= TAB_SWIPE.VELOCITY_WINDOW_MS) ?? last;
    const elapsed = last.time - first.time;
    return elapsed > 0 ? (last.x - first.x) / elapsed : 0;
}

/**
 * The tab a swipe leads to when the finger lifts: the next one (swiped left) or the previous one (swiped right)
 * once it went past a quarter of the width or was flicked that way; a flick back, or no tab that way, keeps it
 * @param swipe - The swipe
 * @param velocity - The finger's speed when it lifted (px per ms)
 * @returns Index of the tab to show
 */
export function swipeTarget(swipe: SwipeState, velocity: number): number {
    const { dx, index, count, width } = swipe;
    const target = index + (dx < 0 ? 1 : -1);
    if (dx === 0 || target < 0 || target >= count) { return index; }
    const fast = Math.abs(velocity) >= TAB_SWIPE.FLICK_SPEED;
    const sameWay = Math.sign(velocity) === Math.sign(dx);
    if (fast && !sameWay) { return index; }
    const far = Math.abs(dx) >= width * TAB_SWIPE.COMMIT_SHARE;
    const flicked = fast && Math.abs(dx) >= TAB_SWIPE.FLICK_MIN_PX;
    return far || flicked ? target : index;
}

/**
 * The side the new panel comes in from
 * @param from - Index of the tab shown so far
 * @param to - Index of the tab to show
 * @returns 1 for a later tab (in from the right, the old one leaving to the left), -1 for an earlier one
 */
export function slideDirection(from: number, to: number): 1 | -1 {
    return to > from ? 1 : -1;
}

/**
 * How long the rest of a slide takes: a whole one {@link TAB_SWIPE.SLIDE_MS}, the rest of a swipe less
 * @param distance - Distance left to slide (px)
 * @param width - Width of a whole slide (px)
 * @returns Duration (ms)
 */
export function slideDuration(distance: number, width: number): number {
    if (width <= 0) { return TAB_SWIPE.MIN_SLIDE_MS; }
    const share = Math.min(1, Math.abs(distance) / width);
    return Math.round(Math.max(TAB_SWIPE.MIN_SLIDE_MS, TAB_SWIPE.SLIDE_MS * share));
}
