/**
 * What sits around an open field menu, shared by both fields:
 *
 * - A backdrop. A click or tap outside the list only closes it, instead of also
 *   opening what lies underneath (a trade row, the map): on a phone the list
 *   covers most of the page.
 * - On a touch screen a bar at the bottom of the screen that closes the menu
 *   and says how many trades the picks show, since a phone has no Esc and the
 *   list leaves hardly any backdrop to tap.
 *
 * @module quick-search/menu-backdrop
 */

const RESULTS_STATUS_ID = 'results-status';

let backdrop: HTMLElement | undefined;
let doneBar: HTMLElement | undefined;
let listener: ((open: boolean) => void) | undefined;
let visible = false;
let swapping = false;

/** Closes the list that is open, if any */
let dismissOpenList: (() => void) | undefined;

/**
 * Be told when a field menu opens or closes. Moving from one field's list to
 * the other's is not reported.
 * @param next - Called with true when a list opens and false when it closes
 */
export function onMenuVisibilityChange(next: (open: boolean) => void): void {
    listener = next;
}

/** "Show 163 trades", from the results count the page already shows */
function updateDoneLabel(): void {
    const status = document.querySelector(`#${RESULTS_STATUS_ID}`)?.textContent.replace(/ found$/, '');
    if (doneBar) { doneBar.textContent = status ? `Show ${status}` : 'Done'; }
}

/**
 * Create a layer that closes the open list when clicked
 * @param tag - Element type
 * @param className - Its class
 * @returns The element, added to the page and hidden
 */
function createLayer(tag: string, className: string): HTMLElement {
    const element = document.createElement(tag);
    element.className = `${className} hidden`;
    // Keep focus in the field: its blur would close the list before the click lands here
    element.addEventListener('mousedown', (event) => { event.preventDefault(); });
    element.addEventListener('click', () => { dismissOpenList?.(); });
    document.body.append(element);
    return element;
}

/**
 * Show or hide the backdrop and the bar
 * @param open - Whether a list is open
 */
function setLayers(open: boolean): void {
    if (!backdrop || !doneBar) {
        backdrop = createLayer('div', 'search-menu-backdrop');
        backdrop.setAttribute('aria-hidden', 'true');
        // Like a modal's backdrop, it locks the page while shown (base.css)
        backdrop.dataset['locksPage'] = '';
        doneBar = createLayer('button', 'search-menu-done');
        // Docked at the window's bottom: the toasts stand above it
        doneBar.dataset['bottomBar'] = '';
        const status = document.querySelector(`#${RESULTS_STATUS_ID}`);
        if (status) { new MutationObserver(updateDoneLabel).observe(status, { childList: true, characterData: true, subtree: true }); }
    }
    backdrop.classList.toggle('hidden', !open);
    doneBar.classList.toggle('hidden', !open);
    updateDoneLabel();
    if (visible !== open && !swapping) {
        visible = open;
        listener?.(open);
    }
}

/**
 * Show the backdrop (and on touch screens the bar) for an open list
 * @param dismiss - Closes that list
 */
export function showBackdrop(dismiss: () => void): void {
    // The other field's list can still be open while browsing it by touch (the field let go of focus)
    if (dismissOpenList && dismissOpenList !== dismiss) {
        swapping = true;
        dismissOpenList();
        swapping = false;
    }
    dismissOpenList = dismiss;
    setLayers(true);
}

/**
 * Hide the backdrop when the list it belongs to closes
 * @param dismiss - Closes that list
 */
export function hideBackdrop(dismiss: () => void): void {
    if (dismissOpenList !== dismiss) { return; }
    dismissOpenList = undefined;
    setLayers(false);
}

/**
 * Where the bar starts, so a list can end above it
 * @returns Top of the bar in viewport pixels, or undefined when it isn't shown (not a touch screen, or no menu open)
 */
export function getDoneBarTop(): number | undefined {
    return doneBar && doneBar.getClientRects().length > 0 ? doneBar.getBoundingClientRect().top : undefined;
}
