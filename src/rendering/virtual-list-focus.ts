/**
 * Keyboard focus in the virtual list's rows (ADR-007), loaded on demand
 * (ADR-021) when a row first gets the focus. It only reads what the list
 * leaves in the DOM (`aria-rowindex`, the grid's `aria-rowcount`, the
 * `--row-height` property) and watches the rows with a MutationObserver, so
 * the list itself knows nothing of it.
 *
 * - One row is the tab stop (roving tabindex, as the ARIA grid pattern asks):
 *   the others, and the buttons in them, are out of the tab order.
 * - Home, End, Page Up and Page Down jump to rows that are not rendered yet.
 * - The focus survives rows being re-created or recycled.
 *
 * @module rendering/virtual-list-focus
 */

/** Rows before the list inside its grid: the column header row */
const HEADER_ROWS = 1;

/** Rows a Page Up or Page Down moves */
const PAGE_ROWS = 10;

/** Frames to wait for the list to render the rows at a new scroll position (scroll event, then its frame) */
const RENDER_FRAMES = 2;

/** Controls inside a row that are only tab stops while their row is */
const ROW_CONTROLS = 'button, a[href]';

const ROW_SELECTOR = '[aria-rowindex]';

/** Jump distance of a key, in rows; Home and End go as far as the list goes */
const JUMP_KEYS: Readonly<Record<string, number | undefined>> = {
    PageDown: PAGE_ROWS,
    PageUp: -PAGE_ROWS,
    Home: -Infinity,
    End: Infinity,
};

/**
 * Index in the list of the row an element is in
 * @param element - A row or an element inside one
 * @returns The index, or undefined outside the rows (the header)
 */
function indexOfRow(element: Element | undefined): number | undefined {
    const value = Number(element?.closest(ROW_SELECTOR)?.getAttribute('aria-rowindex'));
    return value > HEADER_ROWS ? value - HEADER_ROWS - 1 : undefined;
}

/**
 * Wait for the list to render the rows at a new scroll position
 * @returns Promise that resolves after a few frames
 */
async function nextRender(): Promise<void> {
    for (let frame = 0; frame < RENDER_FRAMES; frame++) {
        await new Promise(requestAnimationFrame);
    }
}

/**
 * The row at an index, if it is rendered
 * @param container - The list's container
 * @param index - Index in the list
 * @returns The row, or undefined
 */
function exactRow(container: HTMLElement, index: number): HTMLElement | undefined {
    return container.querySelector<HTMLElement>(`:scope > [aria-rowindex="${String(index + HEADER_ROWS + 1)}"]`) ?? undefined;
}

/**
 * The row at an index, or the nearest rendered one
 * @param container - The list's container
 * @param index - Index in the list
 * @returns The row, or undefined when no row is rendered
 */
function rowAt(container: HTMLElement, index: number): HTMLElement | undefined {
    const first = container.firstElementChild;
    const last = container.lastElementChild;
    const edge = index < (indexOfRow(first ?? undefined) ?? 0) ? first : last;
    return exactRow(container, index) ?? (edge instanceof HTMLElement ? edge : undefined);
}

/**
 * Put a row, and the controls in it, in the tab order or take them out
 * @param row - A row
 * @param tabbable - Whether it is the tab stop
 */
function setTabbable(row: HTMLElement, tabbable: boolean): void {
    row.tabIndex = tabbable ? 0 : -1;
    for (const control of row.querySelectorAll<HTMLElement>(ROW_CONTROLS)) { control.tabIndex = row.tabIndex; }
}

/**
 * Focus the row some steps away, scrolling it into the rendered rows first
 * @param container - The list's container
 * @param from - Index of the focused row
 * @param step - Rows to move; infinite to the first or the last row
 */
async function jump(container: HTMLElement, from: number, step: number): Promise<void> {
    const count = Number(container.closest('[role="grid"]')?.getAttribute('aria-rowcount')) - HEADER_ROWS;
    const target = Math.min(count - 1, Math.max(0, from + step));
    if (target === from) { return; }
    if (!exactRow(container, target)) {
        const rowHeight = Number.parseFloat(container.style.getPropertyValue('--row-height'));
        // The padding stands in for the rows above the rendered ones, so row n is n rows below the container's top
        const top = container.getBoundingClientRect().top + globalThis.scrollY + target * rowHeight;
        globalThis.scrollTo(0, top - globalThis.innerHeight / 2);
        await nextRender();
    }
    exactRow(container, target)?.focus();
}

/**
 * Manage the focus of the rows in `container`
 * @param container - The element the virtual list renders its rows into
 * @returns Function that stops the management
 */
export function manageRowFocus(container: HTMLElement): () => void {
    let tabStop: HTMLElement | undefined;
    let tabStopIndex = 0;
    let focused: { row: Element; index: number } | undefined;
    const prepared = new WeakSet<Element>();

    /** New rows leave the tab order; the tab stop is the row of `tabStopIndex`, or an edge row while that is not rendered */
    function syncTabStop(): void {
        for (const row of container.children) {
            if (row instanceof HTMLElement && !prepared.has(row)) {
                prepared.add(row);
                setTabbable(row, false);
            }
        }
        const next = rowAt(container, tabStopIndex);
        if (next === tabStop) { return; }
        if (tabStop?.isConnected === true) { setTabbable(tabStop, false); }
        tabStop = next;
        if (next) { setTabbable(next, true); }
    }

    /** The focused row was removed: keep the focus in the list, on the same index or the nearest row, without scrolling */
    function restoreFocus(): void {
        if (focused && !focused.row.isConnected && !container.contains(document.activeElement)) {
            rowAt(container, focused.index)?.focus({ preventScroll: true });
        }
        syncTabStop();
    }

    /**
     * Remember the row that has the focus and make it the tab stop
     * @param target - The element that got the focus
     */
    function onFocus(target: Element | undefined): void {
        const row = target?.closest(ROW_SELECTOR);
        const index = indexOfRow(row ?? undefined);
        if (!row || index === undefined) { return; }
        focused = { row, index };
        tabStopIndex = index;
        syncTabStop();
    }
    const onFocusIn = (event: FocusEvent): void => { onFocus(event.target instanceof Element ? event.target : undefined); };
    // Chrome also sends focusout when the focused row is removed: only a row that is still there was left on purpose
    const onFocusOut = (): void => {
        const left = focused;
        queueMicrotask(() => {
            if (focused === left && left?.row.isConnected === true) { focused = undefined; }
        });
    };
    const onKeyDown = (event: KeyboardEvent): void => {
        const step = JUMP_KEYS[event.key];
        const index = indexOfRow(event.target instanceof Element ? event.target : undefined);
        const plain = !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
        if (step === undefined || index === undefined || !plain || !(event.target instanceof HTMLElement && event.target.hasAttribute('aria-rowindex'))) { return; }
        event.preventDefault();
        void jump(container, index, step);
    };
    const observer = new MutationObserver(restoreFocus);

    container.addEventListener('focusin', onFocusIn);
    container.addEventListener('focusout', onFocusOut);
    container.addEventListener('keydown', onKeyDown);
    observer.observe(container, { childList: true });
    // The row that opened this module has the focus already
    onFocus(document.activeElement ?? undefined);
    syncTabStop();

    return () => {
        observer.disconnect();
        container.removeEventListener('focusin', onFocusIn);
        container.removeEventListener('focusout', onFocusOut);
        container.removeEventListener('keydown', onKeyDown);
    };
}
