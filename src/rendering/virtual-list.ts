/**
 * Minimal window-scrolled virtual list for rows of equal height.
 *
 * Only the rows in (and just around) the viewport are in the DOM; padding on
 * the container stands in for the rest. Rows that stay in range are kept, not
 * re-created, so a focused row keeps focus while scrolling.
 *
 * @module rendering/virtual-list
 */

import { keepFocusThrough } from './render.js';

/** Rows rendered beyond each edge of the viewport */
const OVERSCAN_ROWS = 10;

/** Row height used until a rendered row can be measured */
const ESTIMATED_ROW_HEIGHT = 32;

/** Custom property on the container that fixes each row's height (see the trade rows' CSS) */
const ROW_HEIGHT_PROPERTY = '--row-height';

/** Device pixels of rounding error ignored when snapping a height up */
const SNAP_TOLERANCE_PX = 0.01;

/**
 * Whether a size or scale can be computed with: a positive, finite number
 * @param value - Number to check
 * @returns True when usable
 */
function isUsable(value: number): boolean {
    return Number.isFinite(value) && value > 0;
}

/**
 * Round a height up to a whole number of device pixels. Rows of a fractional
 * number of device pixels (32 px at 110% zoom is 35.2) are drawn 35 or 36
 * pixels tall, so their gaps and heights alternate. Rounding up, so that the
 * row never ends up shorter than its content.
 * @param cssPixels - Height in CSS px
 * @param scale - Device pixels per CSS px
 * @returns The height in CSS px that is a whole number of device pixels
 */
export function snapToDevicePixels(cssPixels: number, scale: number): number {
    if (!isUsable(scale) || !isUsable(cssPixels)) { return cssPixels; }
    // The tolerance keeps 32 px at 125% (exactly 40 device px) from creeping up to 41
    return Math.max(1, Math.ceil(cssPixels * scale - SNAP_TOLERANCE_PX)) / scale;
}

/**
 * How far to move something down to put its top edge on a whole device pixel.
 * Rows that start halfway between two device pixels are rounded up or down
 * one by one, so their gaps alternate.
 * @param position - Top edge in CSS px
 * @param scale - Device pixels per CSS px
 * @returns Distance in CSS px, less than one device pixel
 */
export function alignToDevicePixels(position: number, scale: number): number {
    if (!isUsable(scale)) { return 0; }
    const device = position * scale;
    const fraction = device - Math.floor(device);
    return fraction < SNAP_TOLERANCE_PX || 1 - fraction < SNAP_TOLERANCE_PX ? 0 : (1 - fraction) / scale;
}

export interface VisibleRangeInput {
    /** Viewport top relative to the first row, in px (negative when the list starts below it) */
    readonly offset: number;
    readonly viewportHeight: number;
    readonly rowHeight: number;
    readonly count: number;
    readonly overscan: number;
}

/**
 * Rows to render for a scroll position.
 * @param input - Scroll offset, sizes and row count
 * @returns Half-open index range [start, end)
 *
 * @example
 * getVisibleRange({ offset: 320, viewportHeight: 640, rowHeight: 32, count: 1000, overscan: 10 })
 * // { start: 0, end: 40 }
 */
export function getVisibleRange(input: VisibleRangeInput): { start: number; end: number } {
    const { offset, viewportHeight, rowHeight, count, overscan } = input;
    const first = Math.floor(Math.max(0, offset) / rowHeight);
    const last = Math.ceil(Math.max(0, offset + viewportHeight) / rowHeight);
    const start = Math.min(count, Math.max(0, first - overscan));
    const end = Math.min(count, last + overscan);
    return { start, end: Math.max(start, end) };
}

/**
 * The row in the middle of the window, the one a reader looks at; only while
 * the list's start is scrolled above the window's top (at the top, rows added
 * above simply show)
 * @param input - Where the list is and its rows
 * @param input.listTop - The list's top relative to the window's top (negative: scrolled into it)
 * @param input.viewportHeight - The window's height
 * @param input.rowHeight - One row's height
 * @param input.count - Number of rows
 * @returns The row's index, or undefined at the top or without rows
 *
 * @example
 * getMiddleRow({ listTop: -320, viewportHeight: 400, rowHeight: 32, count: 100 }); // 16
 */
export function getMiddleRow(input: { readonly listTop: number; readonly viewportHeight: number; readonly rowHeight: number; readonly count: number }): number | undefined {
    const { listTop, viewportHeight, rowHeight, count } = input;
    if (listTop >= 0 || count === 0 || rowHeight <= 0) { return undefined; }
    return Math.min(count - 1, Math.floor((viewportHeight / 2 - listTop) / rowHeight));
}

export interface VirtualList<T> {
    /**
     * Replace the items; visible rows are rendered again. With `keep`, the item
     * in the middle of the window stays there when items come or go above it
     * (found again by its key): the list scrolls by the rows it moved
     */
    setItems: (items: readonly T[], keep?: KeepInView<T>) => void;
    /** Remove listeners, rows and the scroll padding */
    destroy: () => void;
}

/** How {@link VirtualList.setItems} finds the item it keeps in place among the new items */
export interface KeepInView<T> {
    /** An item's identity, the same for the same thing in the old and the new items */
    readonly keyOf: (item: T) => string;
}

/** Rows before the list inside its grid: the column header row */
const HEADER_ROWS = 1;

/** Half-open index range [start, end) of rows */
interface RowRange {
    readonly start: number;
    readonly end: number;
}

/**
 * Bring the rendered rows from one range to another, keeping the rows that are in both
 * @param container - The list's container, holding the rows of `from`
 * @param move - The ranges, and how to create the rows of a range
 * @param move.from - Rows rendered now
 * @param move.to - Rows to show
 * @param move.renderRows - Creates the rows of a range
 */
function moveRows(container: HTMLElement, move: { from: RowRange; to: RowRange; renderRows: (start: number, end: number) => HTMLElement[] }): void {
    const { from, to: { start, end }, renderRows } = move;
    if (start >= from.end || end <= from.start) {
        container.replaceChildren(...renderRows(start, end));
        return;
    }
    for (let index = from.start; index < start; index++) { container.firstElementChild?.remove(); }
    for (let index = end; index < from.end; index++) { container.lastElementChild?.remove(); }
    container.prepend(...renderRows(start, Math.min(from.start, end)));
    container.append(...renderRows(Math.max(from.end, start), end));
}

/**
 * Measure the first row's natural height and fix every row to it, in whole
 * device pixels, with the list starting on one
 * @param container - The list's container
 * @returns The row height in CSS px and the list's nudge down; undefined (and nothing fixed) without a measurable row
 */
function fixRowHeight(container: HTMLElement): { readonly rowHeight: number; readonly nudge: number } | undefined {
    const row = container.firstElementChild;
    if (!(row instanceof HTMLElement)) { return undefined; }
    const scale = globalThis.devicePixelRatio;
    container.style.removeProperty(ROW_HEIGHT_PROPERTY);
    container.style.removeProperty('top');
    const natural = row.getBoundingClientRect().height;
    if (natural <= 0) { return undefined; }
    const rowHeight = snapToDevicePixels(natural, scale);
    container.style.setProperty(ROW_HEIGHT_PROPERTY, `${String(rowHeight)}px`);
    const nudge = alignToDevicePixels(container.getBoundingClientRect().top + globalThis.scrollY, scale);
    container.style.setProperty('top', `${String(nudge)}px`);
    return { rowHeight, nudge };
}

/** The rows' height and the list's start on a whole device pixel */
interface RowMeasure {
    /** The row height in CSS px: an estimate until a row was measured */
    readonly height: () => number;
    /** Whether a real row has been measured: the height only changes with the window's size or zoom */
    readonly measured: () => boolean;
    /** Measure the first row and fix every row to it */
    readonly measure: () => void;
    /**
     * Keep the list starting on a whole device pixel when what is above it
     * changed height (a pill row came or went), from a position read anyway:
     * no layout of its own, unlike measuring the rows again
     */
    readonly realign: (top: number) => void;
}

/**
 * Keep a list's row height and its alignment to device pixels
 * @param container - The list's container
 * @returns Its measure
 */
function createRowMeasure(container: HTMLElement): RowMeasure {
    let rowHeight = ESTIMATED_ROW_HEIGHT;
    let measured = false;
    /** How far the list is moved down to start on a whole device pixel */
    let nudge = 0;
    return {
        height: () => rowHeight,
        measured: () => measured,
        measure: () => {
            const fixed = fixRowHeight(container);
            if (!fixed) { return; }
            ({ rowHeight, nudge } = fixed);
            measured = true;
        },
        realign: (top) => {
            const next = alignToDevicePixels(top - nudge + globalThis.scrollY, globalThis.devicePixelRatio);
            if (next === nudge) { return; }
            nudge = next;
            container.style.setProperty('top', `${String(nudge)}px`);
        },
    };
}

/** The item in the middle of the window before new items came: to find it again among them */
interface KeptItem<T> {
    readonly index: number;
    readonly key: string;
    readonly keyOf: (item: T) => string;
}

/**
 * Note the item in the middle of the window, while the list is scrolled into
 * @param container - The list's container
 * @param list - Its items and row height
 * @param list.items - The items shown
 * @param list.rowHeight - One row's height
 * @param keep - How an item is found again
 * @returns The note, or undefined at the list's top
 */
function noteItemInMiddle<T>(container: HTMLElement, list: { readonly items: readonly T[]; readonly rowHeight: number }, keep: KeepInView<T>): KeptItem<T> | undefined {
    const index = getMiddleRow({ listTop: container.getBoundingClientRect().top, viewportHeight: globalThis.innerHeight, rowHeight: list.rowHeight, count: list.items.length });
    const item = index === undefined ? undefined : list.items[index];
    return index === undefined || item === undefined ? undefined : { index, key: keep.keyOf(item), keyOf: keep.keyOf };
}

/**
 * How many rows the noted item moved among the new items
 * @param kept - The noted item
 * @param items - The new items
 * @returns Rows down (negative: up); 0 when it is gone
 */
function rowsMoved<T>(kept: KeptItem<T>, items: readonly T[]): number {
    const index = items.findIndex(item => kept.keyOf(item) === kept.key);
    return index === -1 ? 0 : index - kept.index;
}

/**
 * Render a long list into `container`, which scrolls with the window.
 * When the container sits in an ARIA grid, the grid gets `aria-rowcount` and
 * every rendered row `aria-rowindex`, so assistive technology reports the
 * position among all rows although only a few are in the DOM.
 * @param container - Block element in the page flow
 * @param renderItem - Creates the element for one item
 * @returns Handle to update or remove the list
 */
export function createVirtualList<T>(container: HTMLElement, renderItem: (item: T) => HTMLElement): VirtualList<T> {
    let items: readonly T[] = [];
    const rows = createRowMeasure(container);
    let rendered = { start: 0, end: 0 };
    let frame: number | undefined;
    const grid = container.closest('[role="grid"]');

    function currentRange(): { start: number; end: number } {
        return getVisibleRange({
            // Row i sits at the container's top + i rows: the top padding stands in for the rows above
            offset: -container.getBoundingClientRect().top,
            viewportHeight: globalThis.innerHeight,
            count: items.length,
            overscan: OVERSCAN_ROWS,
            rowHeight: rows.height(),
        });
    }

    function renderRows(start: number, end: number): HTMLElement[] {
        return items.slice(start, end).map((item, offset) => {
            const row = renderItem(item);
            row.setAttribute('aria-rowindex', String(start + offset + 1 + HEADER_ROWS));
            return row;
        });
    }

    /**
     * Bring the DOM to the range, keeping rows that stay in it
     * @param range - Rows to show
     * @param range.start - First row index
     * @param range.end - Index after the last row
     * @param reset - Re-create every row (items changed)
     */
    function apply(range: { start: number; end: number }, reset: boolean): void {
        const { start, end } = range;
        if (reset) {
            // New items, rows built anew: as every redraw, it keeps the focus on the control at its place (ADR-066)
            keepFocusThrough(container, () => { container.replaceChildren(...renderRows(start, end)); });
        } else {
            moveRows(container, { from: rendered, to: range, renderRows });
        }
        rendered = { start, end };
        const rowHeight = rows.height();
        container.style.paddingTop = `${String(start * rowHeight)}px`;
        container.style.paddingBottom = `${String((items.length - end) * rowHeight)}px`;
    }

    function update(): void {
        frame = undefined;
        const range = currentRange();
        if (range.start !== rendered.start || range.end !== rendered.end) { apply(range, false); }
    }

    function scheduleUpdate(): void {
        frame ??= requestAnimationFrame(update);
    }

    function onResize(): void {
        rows.measure();
        scheduleUpdate();
    }

    globalThis.addEventListener('scroll', scheduleUpdate, { passive: true });
    globalThis.addEventListener('resize', onResize);

    return {
        setItems(next, keep): void {
            // Read before the items change: which item the reader looks at
            const kept = keep && noteItemInMiddle(container, { items, rowHeight: rows.height() }, keep);
            items = next;
            grid?.setAttribute('aria-rowcount', String(items.length + HEADER_ROWS));
            if (rows.measured()) {
                // The rows keep their height: only the list's start may need a nudge
                rows.realign(container.getBoundingClientRect().top);
                apply(currentRange(), true);
                const moved = kept ? rowsMoved(kept, items) : 0;
                // Scroll with the rows that came or went above, and draw the new place before the browser paints
                if (moved !== 0) { globalThis.scrollBy({ top: moved * rows.height(), behavior: 'instant' }); update(); }
                return;
            }
            apply(currentRange(), true);
            const estimate = rows.height();
            rows.measure();
            // The first real row may differ from the estimate: lay out again with its height
            if (rows.height() !== estimate) { apply(currentRange(), true); }
        },
        destroy(): void {
            globalThis.removeEventListener('scroll', scheduleUpdate);
            globalThis.removeEventListener('resize', onResize);
            if (frame !== undefined) { cancelAnimationFrame(frame); }
            container.replaceChildren();
            grid?.removeAttribute('aria-rowcount');
            for (const property of ['padding-top', 'padding-bottom', ROW_HEIGHT_PROPERTY, 'top']) { container.style.removeProperty(property); }
        },
    };
}
