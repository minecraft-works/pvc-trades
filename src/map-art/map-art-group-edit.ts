/**
 * Groups made by hand on the Map Art page (ADR-049 section 15): sorted by
 * Similar and in arrange mode, a trusted player drags photos (the picked
 * ones, or the one under the pointer) onto another group, onto New group or
 * onto Back to automatic; a group's Ungroup gives its photos back to the
 * colours. The same by keyboard: pick photos, then Move here, New group or
 * Back to automatic. Dropping on an automatic group makes it a group made by
 * hand. Mouse drags after a few pixels; touch after a long press, so the page
 * still scrolls. Lazy, with the page.
 *
 * @module map-art/map-art-group-edit
 */

import { html, type TemplateResult } from 'lit-html';

import { showToast } from '../rendering/toast.js';
import { describeOutcome, moveToGroup, newGroupId, ungroup } from './map-art-arrange-api.js';
import type { GroupActions } from './map-art-cards.js';
import type { PhotoGroup } from './map-art-grouping.js';
import { type GalleryPicture, photoMaps } from './map-art-index.js';

/** Pixels a mouse moves before a press becomes a drag */
const DRAG_START_PX = 6;

/** A touch held this long becomes a drag */
const LONG_PRESS_MS = 350;

/** Within this many pixels of the body's top or bottom, a drag scrolls it */
const SCROLL_EDGE_PX = 60;

/** Pixels a drag scrolls per frame at the edge */
const SCROLL_STEP_PX = 14;

/** Where photos go: a group on the page, a new group, or back to automatic */
type Target = 'new' | 'auto' | { readonly index: number };

/** What editing the groups needs from the page */
export interface GroupEditContext {
    /** The groups shown, in order */
    readonly groups: readonly PhotoGroup<GalleryPicture>[];
    /** The history Worker */
    readonly historyUrl: string;
    /** The photos picked in arrange mode */
    readonly picked: () => readonly GalleryPicture[];
    /** Draws the page again after a change, revealing the photo that moved */
    readonly refresh: (savedKey?: string) => void;
}

/**
 * The maps of some photos, once each
 * @param pictures - The photos
 * @returns Their maps' hashes
 */
function mapsOf(pictures: readonly GalleryPicture[]): readonly string[] {
    return [...new Set(pictures.flatMap(picture => photoMaps(picture)))];
}

/**
 * Put photos somewhere, tell how it went, and draw the page again
 * @param context - The page's groups and what draws it again
 * @param pictures - The photos
 * @param target - Where they go
 */
async function move(context: GroupEditContext, pictures: readonly GalleryPicture[], target: Target): Promise<void> {
    if (pictures.length === 0) {
        showToast({ message: 'Pick the pictures to move first, or drag them.' });
        return;
    }
    let [maps, to] = [mapsOf(pictures), target === 'auto' ? undefined : newGroupId()];
    if (typeof target === 'object') {
        const group = context.groups[target.index];
        if (!group) { return; }
        // An automatic group becomes one made by hand, with the photos it had
        [maps, to] = group.id === undefined ? [mapsOf([...group.photos, ...pictures]), to] : [maps, group.id];
    }
    const outcome = await moveToGroup(context.historyUrl, maps, to);
    if (outcome !== 'done') {
        showToast({ message: describeOutcome(outcome), tone: 'alert' });
        return;
    }
    const what = pictures.length === 1 ? '1 picture' : `${String(pictures.length)} pictures`;
    showToast({ message: target === 'auto' ? `${what} grouped by colour again.` : `Moved ${what}.` });
    context.refresh(pictures[0]?.hash);
}

/**
 * What the groups' buttons do
 * @param context - The page's groups and what draws it again
 * @returns The actions
 */
export function groupActions(context: GroupEditContext): GroupActions {
    return {
        moveHere: (index) => { void move(context, context.picked(), { index }); },
        ungroup: (id) => {
            const first = context.groups.find(group => group.id === id)?.photos[0]?.hash;
            void ungroup(context.historyUrl, id).then((outcome) => {
                if (outcome !== 'done') {
                    showToast({ message: describeOutcome(outcome), tone: 'alert' });
                    return;
                }
                showToast({ message: 'Ungrouped: the colours group these pictures again.' });
                context.refresh(first);
            });
        },
    };
}

/**
 * The arrange bar's group buttons: drop targets, and for the picked photos by keyboard
 * @param context - The page's groups and what draws it again
 * @returns Template
 */
export function groupBarTemplate(context: GroupEditContext): TemplateResult {
    return html`<button type="button" class="dialog-button map-art-group-drop" data-drop="new" title="Put the picked pictures in a new group"
            @click=${() => { void move(context, context.picked(), 'new'); }}>New group</button>
        <button type="button" class="dialog-button map-art-group-drop" data-drop="auto" title="Let the colours group the picked pictures again"
            @click=${() => { void move(context, context.picked(), 'auto'); }}>Back to automatic</button>`;
}

/** A drag in progress */
interface Drag {
    readonly pictures: readonly GalleryPicture[];
    readonly ghost: HTMLElement;
    target?: { readonly element: Element; readonly where: Target } | undefined;
    scroll: number;
    frame?: number | undefined;
}

/**
 * Where a point drops: a group, or one of the bar's buttons
 * @param page - The page's element
 * @param x - Client x
 * @param y - Client y
 * @returns The target and its element, or undefined
 */
function targetAt(page: HTMLElement, x: number, y: number): { readonly element: Element; readonly where: Target } | undefined {
    const under = document.elementFromPoint(x, y);
    if (!under || !page.contains(under)) { return undefined; }
    const drop = under.closest<HTMLElement>('[data-drop]');
    if (drop) { return { element: drop, where: drop.dataset['drop'] === 'auto' ? 'auto' : 'new' }; }
    const group = under.closest<HTMLElement>('.map-art-group');
    const index = Number(group?.dataset['groupIndex']);
    return group && Number.isInteger(index) ? { element: group, where: { index } } : undefined;
}

/**
 * A small picture of what is dragged, following the pointer
 * @param photo - The photo pressed
 * @param count - How many photos are dragged
 * @returns The ghost, in the page
 */
function makeGhost(photo: Element, count: number): HTMLElement {
    const ghost = document.createElement('div');
    ghost.className = 'map-art-drag-ghost';
    const source = photo.querySelector('canvas');
    if (source instanceof HTMLCanvasElement) {
        const copy = document.createElement('canvas');
        copy.width = source.width;
        copy.height = source.height;
        copy.getContext('2d')?.drawImage(source, 0, 0);
        ghost.append(copy);
    }
    if (count > 1) {
        const badge = document.createElement('span');
        badge.className = 'map-art-drag-count';
        badge.textContent = String(count);
        ghost.append(badge);
    }
    document.body.append(ghost);
    return ghost;
}

/**
 * Follow the pointer: move the ghost, mark the target, scroll near the edges
 * @param page - The page's element
 * @param drag - The drag
 * @param event - The pointer
 */
function follow(page: HTMLElement, drag: Drag, event: PointerEvent): void {
    drag.ghost.style.translate = `${String(event.clientX + 12)}px ${String(event.clientY + 12)}px`;
    const target = targetAt(page, event.clientX, event.clientY);
    if (target?.element !== drag.target?.element) {
        drag.target?.element.classList.remove('is-drop-target');
        target?.element.classList.add('is-drop-target');
    }
    drag.target = target;
    scrollNearEdges(page, drag, event.clientY);
}

/**
 * Scroll the page while a drag is near the top (under the search header) or
 * the bottom (over the arrange bar, whose drop targets don't scroll) of what shows the photos
 * @param page - The page's element
 * @param drag - The drag
 * @param y - The pointer's client y
 */
function scrollNearEdges(page: HTMLElement, drag: Drag, y: number): void {
    const top = document.querySelector('body > header')?.getBoundingClientRect().bottom ?? 0;
    const bottom = Math.min(globalThis.innerHeight, page.querySelector('.map-art-arrange-bar:not([hidden])')?.getBoundingClientRect().top ?? Infinity);
    drag.scroll = 0;
    if (y < Math.max(top, 0) + SCROLL_EDGE_PX) { drag.scroll = -SCROLL_STEP_PX; }
    if (y > bottom - SCROLL_EDGE_PX && y < bottom) { drag.scroll = SCROLL_STEP_PX; }
    if (drag.scroll !== 0 && drag.frame === undefined) {
        const step = (): void => {
            globalThis.scrollBy(0, drag.scroll);
            drag.frame = drag.scroll === 0 ? undefined : requestAnimationFrame(step);
        };
        drag.frame = requestAnimationFrame(step);
    }
}

/**
 * End a drag: drop on its target, if any
 * @param drag - The drag
 * @param context - The page's groups and what draws it again
 * @param drop - Whether to drop (false when cancelled)
 */
function finish(drag: Drag, context: GroupEditContext, drop: boolean): void {
    drag.scroll = 0;
    if (drag.frame !== undefined) { cancelAnimationFrame(drag.frame); }
    drag.ghost.remove();
    drag.target?.element.classList.remove('is-drop-target');
    document.documentElement.classList.remove('is-dragging-map-art');
    if (drop && drag.target) { void move(context, drag.pictures, drag.target.where); }
}

/**
 * The photos a press on a photo drags: the picked ones when it is picked, else it alone
 * @param photo - The photo's element
 * @param context - The page's groups
 * @returns The photos, or none for an unknown photo
 */
function draggedBy(photo: HTMLElement, context: GroupEditContext): readonly GalleryPicture[] {
    const hash = photo.dataset['hash'];
    const picked = context.picked();
    if (picked.some(picture => picture.hash === hash)) { return picked; }
    const own = context.groups.flatMap(group => group.photos).find(picture => picture.hash === hash);
    return own ? [own] : [];
}

/**
 * Let photos be dragged between groups while arranging. Call again after each
 * draw; the listeners are added once per page and read the latest groups
 * @param page - The page's element
 * @param context - The page's groups and what draws it again
 */
export function attachGroupDrag(page: HTMLElement, context: GroupEditContext): void {
    latest = context;
    if (page.dataset['groupDrag'] === 'true') { return; }
    page.dataset['groupDrag'] = 'true';
    page.addEventListener('pointerdown', (event) => { press(page, event); });
    // A drag by touch must not scroll the page
    page.addEventListener('touchmove', (event) => { if (active) { event.preventDefault(); } }, { passive: false });
    // The click that ends a drag must not pick the photo too
    page.addEventListener('click', (event) => {
        if (!justDragged) { return; }
        justDragged = false;
        event.stopPropagation();
        event.preventDefault();
    }, { capture: true });
}

/** The page's latest groups, for the listeners added once */
let latest: GroupEditContext | undefined;

/** The drag in progress */
let active: Drag | undefined;

/** A drag just ended: the click that follows is swallowed */
let justDragged = false;

/**
 * A press on a photo while arranging grouped photos: it may become a drag
 * @param page - The page's element
 * @param event - The press
 */
function press(page: HTMLElement, event: PointerEvent): void {
    const context = latest;
    const photo = event.target instanceof Element ? event.target.closest<HTMLElement>('.map-art-group .map-art-photo') : undefined;
    justDragged = false;
    if (!context || !photo || event.button !== 0 || page.querySelector('[data-arranging="true"]') === null) { return; }
    const [startX, startY] = [event.clientX, event.clientY];
    const begin = (at: PointerEvent): void => {
        const pictures = draggedBy(photo, context);
        if (pictures.length === 0) { return; }
        document.documentElement.classList.add('is-dragging-map-art');
        active = { pictures, ghost: makeGhost(photo, pictures.length), scroll: 0 };
        follow(page, active, at);
    };
    const timer = event.pointerType === 'touch' ? setTimeout(() => { begin(event); }, LONG_PRESS_MS) : undefined;
    const moved = (at: PointerEvent): void => {
        if (active) {
            follow(page, active, at);
            return;
        }
        if (Math.hypot(at.clientX - startX, at.clientY - startY) < DRAG_START_PX) { return; }
        // A touch that moves before the long press scrolls instead
        if (timer === undefined) { begin(at); } else { stop(false); }
    };
    const stop = (drop: boolean): void => {
        clearTimeout(timer);
        globalThis.removeEventListener('pointermove', moved);
        globalThis.removeEventListener('pointerup', up);
        globalThis.removeEventListener('pointercancel', cancel);
        if (!active) { return; }
        justDragged = true;
        finish(active, context, drop);
        active = undefined;
    };
    const up = (): void => { stop(true); };
    const cancel = (): void => { stop(false); };
    globalThis.addEventListener('pointermove', moved);
    globalThis.addEventListener('pointerup', up);
    globalThis.addEventListener('pointercancel', cancel);
}
