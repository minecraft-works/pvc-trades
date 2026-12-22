/**
 * The focus given back to where it was (a dialog closed, Back or Forward
 * returned to a view): not a keyboard move, so a button that gets it back is
 * drawn without a ring until the focus moves on (`.focus-restored`, in the
 * `states` layer of styles/states.css, which every component's ring gives way to).
 *
 * @module rendering/focus-back
 */

/** Marks a button that got its focus back */
const RESTORED = 'focus-restored';

/**
 * Draw the element that has the focus as given back, until the focus moves on
 * @param focused - The element with the focus
 */
export function markFocusBack(focused: Element | null): void {
    if (!(focused instanceof HTMLButtonElement)) { return; }
    focused.classList.add(RESTORED);
    focused.addEventListener('blur', () => { focused.classList.remove(RESTORED); }, { once: true });
}

/**
 * Give the focus back to an element, drawn as given back
 * @param element - Where the focus was
 * @param options - How (without scrolling, when the page's place is put back on its own)
 */
export function giveFocusBack(element: HTMLElement, options?: FocusOptions): void {
    element.focus(options);
    if (document.activeElement === element) { markFocusBack(element); }
}
