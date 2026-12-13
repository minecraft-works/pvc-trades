/**
 * Tabbed dialogs slide between their tabs and follow a finger (ADR-036): a
 * new tab's panel slides in from the side it lies on while the old one
 * slides out, and a sideways swipe on a touch screen drags the panel, with
 * its neighbour beside it, and changes the tab when let go far or fast
 * enough. Loaded with the dialogs that have tabs (the cart, the help), never
 * in the initial chunk.
 *
 * It only watches the tabs: the dialog keeps selecting them its own way
 * (`aria-selected`, its panel shown) on a click or a key, and a swipe clicks
 * the tab it leads to. When the selected tab changes, the old panel stays
 * shown over the new one's place (`.tab-slide-ghost`, inert) until it has slid
 * out, so the body keeps its height. Instant with reduced motion, or with the
 * animations off in tests (ADR-003). Only touch swipes: a mouse drag selects text.
 *
 * Nothing moves until a gesture is clearly sideways, and one that moves up or
 * down first stays a scroll for good (scrolled here when the browser left it
 * to the page). However a gesture ends (lift, cancel, the finger's element
 * gone, the tab changed elsewhere, the page hidden, the dialog closed), the
 * panels go back and the one beside is hidden again.
 *
 * @module dialogs/tab-swipe
 */

import { shouldDisableAnimations } from '../rendering/animations.js';
import { dragOffset, lockAxis, slideDirection, slideDuration, type SwipeSample, swipeTarget, swipeVelocity, TAB_SWIPE } from './tab-swipe-gesture.js';

/** A panel, where it slides from and where to (px) */
type Move = readonly [HTMLElement, number, number];

/** What a dialog with tabs hands over */
export interface TabSlideOptions {
    /** The tablist: its `[role="tab"]` buttons point at their panels with `aria-controls` */
    readonly tablist: HTMLElement;
    /** Holds the panels side by side in time: positioned, it clips them while they slide and takes the swipes */
    readonly host: HTMLElement;
}

/** A finger on the panels */
interface Drag {
    readonly pointerId: number;
    readonly startX: number;
    readonly startY: number;
    /** Where the finger went down */
    readonly target: EventTarget | null;
    /** The finger's recent positions, for its speed */
    samples: readonly SwipeSample[];
    /** Set once the finger moves clearly sideways */
    swipe: {
        readonly index: number;
        readonly count: number;
        readonly width: number;
        readonly panel: HTMLElement;
        /** The panels before and after, shown beside it */
        readonly beside: readonly (HTMLElement | undefined)[];
        offset: number;
    } | undefined;
    /**
     * Set once the finger moves up or down first, while the browser still leaves it to the page: it does when the
     * finger drifted sideways first (`touch-action: pan-y`), so the gesture scrolls by hand
     */
    scroll: {
        readonly element: Element | undefined;
        lastY: number;
    } | undefined;
}

/** One dialog's tabs */
interface Slider extends TabSlideOptions {
    /** Last scroll position of each panel that scrolls, which hiding it loses */
    readonly scrollTops: WeakMap<Element, number>;
    drag: Drag | undefined;
    /** Ends the slide under way at once */
    finish: (() => void) | undefined;
    /** Where the panel was dragged to when the swipe selected a tab: the slide goes on from there */
    startOffset: number;
}

const HOST_CLASS = 'tab-slide-host';
const GHOST_CLASS = 'tab-slide-ghost';
/** The inline box of a panel shown over another */
const BOX = ['top', 'left', 'width', 'height'] as const;
const SELECTED = 'aria-selected';
const EASING = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
const FIELDS = 'input, textarea, select, [contenteditable]';
/** Where a swipe never starts: fields, and anything that asks not to */
const NO_SWIPE = `${FIELDS}, [data-no-tab-swipe]`;
const SCROLLS = new Set(['auto', 'scroll']);

const attached = new WeakSet<HTMLElement>();

/**
 * The tab buttons, in order
 * @param tablist - The tablist
 * @returns Its tabs
 */
function tabsOf(tablist: HTMLElement): HTMLElement[] {
    return [...tablist.querySelectorAll<HTMLElement>('[role="tab"]')];
}

/**
 * The panel a tab shows
 * @param tab - Tab button
 * @returns Its panel
 */
function panelOf(tab: Element | undefined): HTMLElement | undefined {
    const id = tab?.getAttribute('aria-controls') ?? undefined;
    return (id === undefined ? undefined : document.querySelector<HTMLElement>(`#${CSS.escape(id)}`)) ?? undefined;
}

/**
 * Whether tab changes are instant: reduced motion, or the animations off in tests
 * @returns True when they are
 */
function isInstant(): boolean {
    return shouldDisableAnimations() || matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * A transform that moves an element sideways
 * @param x - Offset (px)
 * @returns The transform
 */
function shift(x: number): string {
    return `translateX(${String(x)}px)`;
}

/**
 * Show a panel that is not the selected one over the selected panel's place, out of the flow
 * @param panel - The panel to show
 * @param place - The panel whose place it takes
 */
function showOver(panel: HTMLElement, place: HTMLElement): void {
    const { offsetTop, offsetLeft, offsetWidth, offsetHeight } = place;
    panel.classList.add(GHOST_CLASS);
    panel.inert = true;
    const box = { top: offsetTop, left: offsetLeft, width: offsetWidth, height: offsetHeight };
    for (const property of BOX) { panel.style.setProperty(property, `${String(box[property])}px`); }
}

/**
 * Put a panel back as its dialog has it
 * @param panel - Panel
 */
function settle(panel: HTMLElement | undefined): void {
    if (!panel) { return; }
    if (panel.classList.contains(GHOST_CLASS)) {
        panel.classList.remove(GHOST_CLASS);
        panel.inert = false;
        for (const property of BOX) { panel.style.removeProperty(property); }
    }
    panel.style.transform = '';
}

/**
 * Slide panels from one offset to another, then settle them; ends the slide under way first
 * @param slider - The dialog's tabs
 * @param moves - Each panel with its start and end offset
 */
function slide(slider: Slider, moves: readonly Move[]): void {
    slider.finish?.();
    const width = moves[0]?.[0].offsetWidth ?? 0;
    const distance = Math.max(...moves.map(([, from, to]) => Math.abs(to - from)));
    const timing = { duration: slideDuration(distance, width), easing: EASING };
    const animations = moves.map(([panel, from, to]) => {
        panel.style.transform = '';
        return panel.animate([{ transform: shift(from) }, { transform: shift(to) }], timing);
    });
    const finish = (): void => {
        if (slider.finish !== finish) { return; }
        slider.finish = undefined;
        for (const animation of animations) { animation.cancel(); }
        for (const [panel] of moves) { settle(panel); }
    };
    slider.finish = finish;
    Promise.all(animations.map(animation => animation.finished)).then(finish).catch(finish);
}

/**
 * The selected tab changed: slide the old panel out and the new one in, from where a swipe left them
 * @param slider - The dialog's tabs
 * @param fromTab - The tab selected so far
 * @param toTab - The tab selected now
 */
function tabChanged(slider: Slider, fromTab: HTMLElement, toTab: HTMLElement): void {
    // Changed by something else during a swipe: the panels settle below, and the finger moves nothing more
    slider.drag = undefined;
    slider.finish?.();
    const offset = slider.startOffset;
    slider.startOffset = 0;
    const tabs = tabsOf(slider.tablist);
    for (const tab of tabs) { settle(panelOf(tab)); }
    const [from, to] = [panelOf(fromTab), panelOf(toTab)];
    if (to) { slider.scrollTops.delete(to); }
    if (!from || !to || from === to || isInstant() || slider.host.closest('dialog')?.open !== true) { return; }

    const direction = slideDirection(tabs.indexOf(fromTab), tabs.indexOf(toTab));
    showOver(from, to);
    from.scrollTop = slider.scrollTops.get(from) ?? 0;
    const width = to.offsetWidth;
    slide(slider, [[from, offset, -direction * width], [to, offset + direction * width, 0]]);
}

/**
 * Watch the tabs' `aria-selected`, whoever changes it
 * @param slider - The dialog's tabs
 */
function watchSelection(slider: Slider): void {
    new MutationObserver((records) => {
        const fromTab = records.find(record => record.oldValue === 'true'
            && record.target instanceof HTMLElement && record.target.getAttribute(SELECTED) !== 'true')?.target;
        const toTab = tabsOf(slider.tablist).find(tab => tab.getAttribute(SELECTED) === 'true');
        if (fromTab instanceof HTMLElement && toTab) { tabChanged(slider, fromTab, toTab); }
    }).observe(slider.tablist, { subtree: true, attributeFilter: [SELECTED], attributeOldValue: true });
}

/**
 * Whether a sideways swipe from where a finger went down belongs to something else: a field, or a part that
 * scrolls sideways
 * @param target - Where the finger went down
 * @param host - The panels' holder
 * @returns True when the tabs leave it alone
 */
function belongsElsewhere(target: EventTarget | null, host: HTMLElement): boolean {
    if (!(target instanceof Element) || target.closest(NO_SWIPE)) { return true; }
    for (let element: Element | undefined = target; element && element !== host; element = element.parentElement ?? undefined) {
        if (element.scrollWidth > element.clientWidth && SCROLLS.has(getComputedStyle(element).overflowX)) { return true; }
    }
    return false;
}

/**
 * What a finger moving up or down scrolls: the nearest part that scrolls vertically, up to the panels' holder
 * @param target - Where the finger went down
 * @param host - The panels' holder
 * @returns The scrolling part, if any
 */
function scrollerOf(target: EventTarget | null, host: HTMLElement): Element | undefined {
    for (let element = target instanceof Element ? target : undefined; element; element = element.parentElement ?? undefined) {
        if (element.scrollHeight > element.clientHeight && SCROLLS.has(getComputedStyle(element).overflowY)) { return element; }
        if (element === host) { return undefined; }
    }
    return undefined;
}

/**
 * The finger moved clearly sideways: the selected panel follows it from now on, its neighbours beside it
 * @param slider - The dialog's tabs
 * @param drag - The finger
 */
function beginSwipe(slider: Slider, drag: Drag): void {
    const tabs = tabsOf(slider.tablist);
    const index = tabs.findIndex(tab => tab.getAttribute(SELECTED) === 'true');
    const panel = panelOf(tabs[index]);
    if (!panel) { return; }
    slider.finish?.();
    const beside = [panelOf(tabs[index - 1]), panelOf(tabs[index + 1])];
    for (const other of beside) {
        if (other) { showOver(other, panel); }
    }
    drag.swipe = { index, panel, beside, count: tabs.length, width: panel.offsetWidth, offset: 0 };
}

/**
 * A finger moved: decide what the gesture is, then move the panels with it, or scroll. Nothing moves sideways
 * until the gesture is clearly a swipe, and a scroll never becomes one.
 * @param slider - The dialog's tabs
 * @param event - The move
 */
function onPointerMove(slider: Slider, event: PointerEvent): void {
    const { drag } = slider;
    if (drag?.pointerId !== event.pointerId) { return; }
    if (drag.scroll) {
        drag.scroll.element?.scrollBy({ top: drag.scroll.lastY - event.clientY, behavior: 'instant' });
        drag.scroll.lastY = event.clientY;
        return;
    }
    const dx = event.clientX - drag.startX;
    if (!drag.swipe) {
        const axis = lockAxis(dx, event.clientY - drag.startY);
        if (axis === 'y') { drag.scroll = { element: scrollerOf(drag.target, slider.host), lastY: event.clientY }; }
        if (axis !== 'x') { return; }
        beginSwipe(slider, drag);
    }
    const { swipe } = drag;
    if (!swipe) { slider.drag = undefined; return; }
    const recent = drag.samples.filter(sample => event.timeStamp - sample.time <= TAB_SWIPE.VELOCITY_WINDOW_MS);
    drag.samples = [...recent, { time: event.timeStamp, x: event.clientX }];
    swipe.offset = dragOffset({ dx, index: swipe.index, count: swipe.count, width: swipe.width });
    const [before, after] = swipe.beside;
    swipe.panel.style.transform = shift(swipe.offset);
    if (before) { before.style.transform = shift(swipe.offset - swipe.width); }
    if (after) { after.style.transform = shift(swipe.offset + swipe.width); }
}

/**
 * The gesture ended without a tab change (the finger lifted short, the browser took it over, a second finger
 * came, or the finger's element went away): put the panels back. Does nothing when no swipe is under way.
 * @param slider - The dialog's tabs
 */
function springBack(slider: Slider): void {
    const swipe = slider.drag?.swipe;
    slider.drag = undefined;
    if (!swipe) { return; }
    const { panel, offset, width, beside } = swipe;
    const [before, after] = beside;
    if (isInstant()) {
        for (const settled of [panel, before, after]) { settle(settled); }
        return;
    }
    const moves: Move[] = [[panel, offset, 0]];
    if (before) { moves.push([before, offset - width, -width]); }
    if (after) { moves.push([after, offset + width, width]); }
    slide(slider, moves);
}

/**
 * Put every panel back at once and forget the finger: the dialog closed, or the page was hidden
 * @param slider - The dialog's tabs
 */
function reset(slider: Slider): void {
    slider.drag = undefined;
    slider.startOffset = 0;
    slider.finish?.();
    for (const tab of tabsOf(slider.tablist)) { settle(panelOf(tab)); }
}

/**
 * The finger lifted: select the tab the swipe leads to, or spring back. The new tab takes the focus, as with the
 * arrow keys, unless the focus is in a field the swipe leaves shown.
 * @param slider - The dialog's tabs
 * @param event - The lift
 */
function onPointerUp(slider: Slider, event: PointerEvent): void {
    const { drag } = slider;
    if (drag?.pointerId !== event.pointerId) { return; }
    const { swipe } = drag;
    if (!swipe) { slider.drag = undefined; return; }
    const state = { dx: event.clientX - drag.startX, index: swipe.index, count: swipe.count, width: swipe.width };
    const tab = tabsOf(slider.tablist)[swipeTarget(state, swipeVelocity(drag.samples))];
    if (!tab || tab.getAttribute(SELECTED) === 'true') { springBack(slider); return; }
    slider.startOffset = swipe.offset;
    tab.click();
    if (tab.getAttribute(SELECTED) !== 'true') { slider.startOffset = 0; springBack(slider); return; }
    slider.drag = undefined;
    const active = document.activeElement;
    const typing = active?.matches(FIELDS) === true && !swipe.panel.contains(active);
    if (!typing) { tab.focus({ preventScroll: true }); }
}

/**
 * Slide a dialog's panels when its tab changes, and let a finger swipe between them. Once per dialog.
 * @param options - The dialog's tablist and the holder of its panels
 */
export function attachTabSlide(options: TabSlideOptions): void {
    const { host } = options;
    if (attached.has(host)) { return; }
    attached.add(host);
    const slider: Slider = { ...options, scrollTops: new WeakMap(), startOffset: 0, drag: undefined, finish: undefined };
    host.classList.add(HOST_CLASS);
    watchSelection(slider);
    host.addEventListener('scroll', ({ target }) => {
        if (target instanceof HTMLElement && target.getAttribute('role') === 'tabpanel') { slider.scrollTops.set(target, target.scrollTop); }
    }, { capture: true, passive: true });
    host.addEventListener('pointerdown', (event) => {
        if (slider.drag) { springBack(slider); }
        if (event.pointerType !== 'touch' || !event.isPrimary || belongsElsewhere(event.target, host)) { return; }
        const { pointerId, clientX: startX, clientY: startY, target } = event;
        slider.drag = { pointerId, startX, startY, target, samples: [], swipe: undefined, scroll: undefined };
    });
    host.addEventListener('pointermove', (event) => { onPointerMove(slider, event); });
    host.addEventListener('pointerup', (event) => { onPointerUp(slider, event); });
    host.addEventListener('pointercancel', () => { springBack(slider); });
    // At the document: when the finger's element is removed (a list drawn again), it fires there
    document.addEventListener('lostpointercapture', (event) => {
        if (slider.drag?.pointerId === event.pointerId) { springBack(slider); }
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) { reset(slider); }
    });
    host.closest('dialog')?.addEventListener('close', () => { reset(slider); });
}
