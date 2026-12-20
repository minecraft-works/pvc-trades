/**
 * The top bar on a phone (ADR-058): the search isn't pinned there, so it
 * scrolls away with the page, and a few pixels up bring it back at once,
 * sticking at the window's top over whatever view shows; a gallery's bar
 * (filter, size) and its group titles stick under it. Scrolling down tucks
 * them away again; a view that shows comes with the tabs that chose it in
 * sight. This sets `data-top-bar` on the root and the heights the
 * stylesheet needs (mobile.css does the rest); on a wider screen the search
 * is pinned and this does nothing. The field in use grows there too, but
 * not for the Buying field's focus on load: only once a field is touched, a
 * key pressed or the focus moved on (`data-fields-used`). Lazy, with the
 * search menus' chunk (app/search-menu-lazy.ts), started as it arrives.
 *
 * @module rendering/top-bar-view
 */

import { followScroll, type TopBarState } from '../views/top-bar.js';

/** Where the bar follows the scroll: a phone, as mobile.css's breakpoint */
const PHONE = '(width <= 600px)';

/** The bar of the view that shows, if it is a gallery */
const GALLERY_BAR = '[role="tabpanel"]:not([hidden]) > .gallery-bar';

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

/** Let the top bar follow the page's scroll on a phone */
export function followTopBar(): void {
    const header = document.querySelector<HTMLElement>('body > header');
    if (!header) { return; }
    const root = document.documentElement;
    const phone = globalThis.matchMedia(PHONE);
    let last = globalThis.scrollY;
    let state: TopBarState = { travel: 0, shown: false };
    let frame = 0;

    const apply = (): void => {
        if (!phone.matches) {
            root.dataset['topBar'] = 'off';
            return;
        }
        root.style.setProperty('--top-bar-height', `${String(header.offsetHeight)}px`);
        const bar = document.querySelector<HTMLElement>(GALLERY_BAR);
        if (bar) { root.style.setProperty('--gallery-bar-height', `${String(bar.offsetHeight)}px`); }
        root.dataset['topBar'] = state.shown ? 'shown' : 'tucked';
    };
    const show = (): void => {
        last = globalThis.scrollY;
        state = { travel: 0, shown: true };
        apply();
    };
    // Typing in a field: the keyboard coming up scrolls the page, and the bar stays as it is
    const typing = (): boolean => document.activeElement instanceof HTMLInputElement
        && header.contains(document.activeElement)
        && root.dataset['fieldsUsed'] === 'true';
    const follow = (): void => {
        frame = 0;
        const y = globalThis.scrollY;
        const delta = y - last;
        last = y;
        if (typing()) { return; }
        state = followScroll(state, delta);
        apply();
    };

    globalThis.addEventListener('scroll', () => {
        if (frame === 0) { frame = requestAnimationFrame(follow); }
    }, { passive: true });
    // The keyboard reaching the bar brings it back
    document.addEventListener('focusin', (event) => {
        if (event.target instanceof Element && (header.contains(event.target) || event.target.closest(GALLERY_BAR))) { show(); }
    });
    phone.addEventListener('change', apply);
    // Pills come and go: the bar tucks away by its whole height
    new ResizeObserver(apply).observe(header);
    // Another view shows (app/views-setup.ts marks it on the root, then puts back its scroll place)
    new MutationObserver(show).observe(root, { attributeFilter: ['data-view'] });
    markFieldsUsed(header);
    apply();
}
