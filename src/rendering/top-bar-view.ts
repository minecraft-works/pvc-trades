/**
 * The top bar (ADR-058), on every screen: the search with its tabs scrolls
 * away with the page, and a few pixels up bring it back at once, sticking at
 * the window's top over whatever view shows; a gallery's bar (filter, size)
 * and its group titles stick under it. Scrolling down tucks them away again;
 * a view that shows comes with the tabs that chose it in sight. This sets
 * `data-top-bar` on the root and the heights the stylesheets need (search.css,
 * dialog-controls.css, base.css), measured as they change. On a phone the field in use grows, but not for the Buying
 * field's focus on load: only once a field is touched, a key pressed or the
 * focus moved on (`data-fields-used`). Lazy, with the search menus' chunk
 * (app/search-menu-lazy.ts), started as it arrives.
 *
 * @module rendering/top-bar-view
 */

import { followScroll, type TopBarState } from '../views/top-bar.js';

/** A touch screen: its keyboard scrolls the page as it comes up */
const TOUCH = '(pointer: coarse)';

/** The bar of the view that shows, if it is a gallery */
const GALLERY_BAR = '[role="tabpanel"]:not([hidden]) > .gallery-bar';

/** The views' panels in place of the trades (index.html) */
const VIEW_PANELS = 'body > [role="tabpanel"]';

/**
 * Mark the search fields used once a field is touched or typed in, a key is pressed or the
 * Buying field's focus on load moves on: the field in use grows then (mobile.css). A press on
 * a field's button doesn't count: the field would grow under it before the click lands
 * @param header - The search card
 */
function markFieldsUsed(header: HTMLElement): void {
    const root = document.documentElement;
    const controller = new AbortController();
    const used = (): void => {
        root.dataset['fieldsUsed'] = 'true';
        controller.abort();
    };
    const options = { capture: true, signal: controller.signal };
    header.addEventListener('pointerdown', (event) => {
        if (event.target instanceof HTMLInputElement) { used(); }
    }, options);
    header.addEventListener('input', used, options);
    document.addEventListener('keydown', used, options);
    document.addEventListener('focusout', used, options);
}

/**
 * Set a data attribute only when it changes
 * @param element - The element
 * @param key - The dataset key
 * @param value - Its value
 */
function mark(element: HTMLElement, key: string, value: string): void {
    if (element.dataset[key] !== value) { element.dataset[key] = value; }
}

/**
 * Keep the heights the stylesheets need up to date: the search's, and the bar's of the gallery
 * that shows. They change with the window's width, the search's pills, a gallery's controls (drawn
 * once its view first shows) and the view that shows, never with the scroll: measured as they
 * change, not per scrolled frame
 * @param header - The search card
 */
function measureBars(header: HTMLElement): void {
    const root = document.documentElement;
    const watched = new WeakSet<Element>();
    const setHeight = (name: string, element: HTMLElement): void => {
        const value = `${String(element.offsetHeight)}px`;
        if (root.style.getPropertyValue(name) !== value) { root.style.setProperty(name, value); }
    };
    const observer = new ResizeObserver(() => {
        setHeight('--top-bar-height', header);
        const bar = document.querySelector<HTMLElement>(GALLERY_BAR);
        if (bar) {
            setHeight('--gallery-bar-height', bar);
            if (!watched.has(bar)) {
                watched.add(bar);
                observer.observe(bar);
            }
        }
    });
    observer.observe(header);
    // A view's panel resizes as it shows, and as its bar and content are drawn
    for (const panel of document.querySelectorAll(VIEW_PANELS)) { observer.observe(panel); }
}

/** Let the top bar follow the page's scroll, on every screen */
export function followTopBar(): void {
    const header = document.querySelector<HTMLElement>('body > header');
    if (!header) { return; }
    const root = document.documentElement;
    const touch = globalThis.matchMedia(TOUCH);
    let last = globalThis.scrollY;
    // The page's height when last seen: the browser moves the scroll itself when it changes
    let height = root.scrollHeight;
    let state: TopBarState = { travel: 0, shown: false };
    let frame = 0;

    const apply = (): void => {
        mark(root, 'topBar', state.shown ? 'shown' : 'tucked');
    };
    const show = (): void => {
        last = globalThis.scrollY;
        state = { travel: 0, shown: true };
        apply();
    };
    // A field's menu hangs from the bar; on a touch screen, typing brings up a keyboard that scrolls the page
    const holding = (): boolean => {
        const field = document.activeElement;
        if (!(field instanceof HTMLInputElement) || !header.contains(field)) { return false; }
        return field.getAttribute('aria-expanded') === 'true' || (touch.matches && root.dataset['fieldsUsed'] === 'true');
    };
    const follow = (): void => {
        frame = 0;
        const y = globalThis.scrollY;
        const delta = y - last;
        last = y;
        const resized = root.scrollHeight !== height;
        height = root.scrollHeight;
        if (!holding()) { state = followScroll(state, delta, resized); }
        apply();
    };

    globalThis.addEventListener('scroll', () => {
        if (frame === 0) { frame = requestAnimationFrame(follow); }
    }, { passive: true });
    // The keyboard reaching the bar brings it back, and stops a smooth scroll still under way (End on the rows),
    // which would tuck it away again
    document.addEventListener('focusin', (event) => {
        if (event.target instanceof Element && (header.contains(event.target) || event.target.closest(GALLERY_BAR))) {
            globalThis.scrollTo({ top: globalThis.scrollY, behavior: 'instant' });
            show();
        }
    });
    // Another view shows (app/views-setup.ts marks it on the root, then puts back its scroll place)
    new MutationObserver(show).observe(root, { attributeFilter: ['data-view'] });
    // The page changing height moves the scroll itself (the browser keeping the reader's place as photos
    // grow, a shorter page): from there on, and in the scroll it makes (followScroll), not the reader's
    new ResizeObserver(() => {
        last = globalThis.scrollY;
        height = root.scrollHeight;
    }).observe(document.body);
    measureBars(header);
    markFieldsUsed(header);
    apply();
}