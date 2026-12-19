/**
 * A gallery view's bar on a phone (ADR-058): the search isn't sticky there,
 * so the bar (filter, size, sort) scrolls away with the rows, and a few
 * pixels up bring it back, sticking at the top over the rows, its group
 * titles sticking under it; scrolling down tucks it away again. The
 * stylesheet does the rest (mobile.css, `[data-bar]`). Lazy, with each
 * gallery.
 *
 * @module rendering/gallery-bar-view
 */

/** How far a scroll must go one way before the bar follows: not on a finger's jitter */
const STEP_PX = 8;

/** Where the bar follows the scroll: a phone, as mobile.css's breakpoint */
const PHONE = '(width <= 600px)';

/**
 * Let a gallery's bar come back when the page scrolls up a little, on a phone (once per view)
 * @param page - The view's element: its bar is a direct child, drawn again at will
 * @param bar - The bar's selector
 */
export function followBarOnScroll(page: HTMLElement, bar: string): void {
    if (Object.hasOwn(page.dataset, 'barFollows')) { return; }
    page.dataset['barFollows'] = 'true';
    const phone = globalThis.matchMedia(PHONE);
    let last = globalThis.scrollY;
    // How far the page went this way since it last turned: up is negative
    let travel = 0;
    let revealed = false;
    let frame = 0;

    const apply = (): void => {
        const element = page.querySelector<HTMLElement>(`:scope > ${bar}`);
        // At its own place it shows anyway; past it, it sticks at the top, shown or tucked
        const past = page.getBoundingClientRect().top < 0;
        if (!phone.matches || !element || !past) {
            page.dataset['bar'] = 'off';
            return;
        }
        page.dataset['bar'] = revealed ? 'shown' : 'tucked';
        page.style.setProperty('--gallery-bar-height', `${String(element.offsetHeight)}px`);
    };
    const follow = (): void => {
        frame = 0;
        const y = globalThis.scrollY;
        const delta = y - last;
        last = y;
        if (page.hidden) { return; }
        travel = Math.sign(delta) === Math.sign(travel) ? travel + delta : delta;
        if (travel <= -STEP_PX) { revealed = true; }
        if (travel >= STEP_PX) { revealed = false; }
        apply();
    };
    globalThis.addEventListener('scroll', () => {
        if (frame === 0) { frame = requestAnimationFrame(follow); }
    }, { passive: true });
    // The keyboard reaching the bar brings it back
    page.addEventListener('focusin', (event) => {
        if (event.target instanceof Element && event.target.closest(bar)) {
            revealed = true;
            apply();
        }
    });
}
