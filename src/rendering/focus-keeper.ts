/**
 * Keeping the keyboard focus through a redraw: when an update replaces the
 * element that had the focus (a cart line's + after its quantity changed, the
 * ★ of a watchlist row that is gone), the focus goes to the element at the
 * same place in the new content, the next control after it, or the nearest
 * focusable element around the content (a dialog's body; for a dialog's
 * footer whose buttons all wait, the element the dialog opened with), never
 * back to the page's body. Scrolling parts on the way down to it that were replaced get
 * their scroll position back, so the focused control stays where it was.
 * Every helper in render.ts runs its redraws through it once it has loaded
 * (the first redraw loads it, ADR-021).
 *
 * @module rendering/focus-keeper
 */

/** Elements the focus can go to: controls, links, and elements made focusable */
const FOCUSABLE = 'a[href], button, input, select, textarea, [tabindex]';

/** Where the focused element sat: its child index at each level, and the scrolled parts on the way */
interface Place {
    readonly path: readonly number[];
    readonly scrolled: readonly { readonly depth: number; readonly top: number; readonly left: number }[];
}

/**
 * Whether an element can take the focus now
 * @param element - Element to check
 * @returns True for a focusable element that is enabled and shown
 */
function canFocus(element: Element): element is HTMLElement {
    return element instanceof HTMLElement
        && element.matches(FOCUSABLE)
        && !element.matches(':disabled')
        && element.checkVisibility();
}

/**
 * Where an element sits in a container
 * @param container - Ancestor of the element
 * @param element - Element inside the container
 * @returns Child indexes from the container's child down to the element, and which of those elements are scrolled
 */
function placeOf(container: Element, element: Element): Place {
    const chain: Element[] = [];
    for (let node = element; node !== container && node.parentElement; node = node.parentElement) {
        chain.push(node);
    }
    const down = chain.toReversed();
    return {
        path: down.map(node => (node.parentElement ? [...node.parentElement.children].indexOf(node) : 0)),
        scrolled: down.flatMap((node, depth) => (node.scrollTop === 0 && node.scrollLeft === 0 ? [] : [{ depth, top: node.scrollTop, left: node.scrollLeft }])),
    };
}

/**
 * The elements at the same place in the new content, one per level; where a
 * level has fewer children now (the last row was removed), its last child
 * @param node - Container that was redrawn (on the way down: the element reached)
 * @param path - Child indexes from {@link placeOf}
 * @returns The elements reached, from the container's child down; shorter when a level is empty
 */
function follow(node: Element, path: readonly number[]): readonly Element[] {
    const [index, ...rest] = path;
    const child = index === undefined ? undefined : node.children[Math.min(index, node.children.length - 1)];
    return child ? [child, ...follow(child, rest)] : [];
}

/**
 * Where the focus goes in the dialog around a container when nothing in or
 * around the container can have it (a dialog's footer whose buttons all wait
 * for a request): the element the dialog takes the focus with on opening
 * (`autofocus`, its body), else its first control
 * @param container - Container that was redrawn
 * @returns Element to focus, or undefined outside a dialog
 */
function dialogFocus(container: Element): HTMLElement | undefined {
    const dialog = container.closest('dialog');
    if (!dialog) { return undefined; }
    const opening = dialog.querySelector('[autofocus]');
    if (opening && canFocus(opening)) { return opening; }
    return [...dialog.querySelectorAll(FOCUSABLE)].find(element => canFocus(element));
}

/**
 * What takes the focus: the element at the old place, else the first control
 * at or after it, else the last control before it, else the nearest focusable
 * element around the container, else the dialog's own (see {@link dialogFocus})
 * @param container - Container that was redrawn
 * @param place - Element at the focused element's old place
 * @returns Element to focus, or undefined when there is none
 */
function findTarget(container: Element, place: Element): HTMLElement | undefined {
    if (place !== container && canFocus(place)) { return place; }
    const controls = [...container.querySelectorAll(FOCUSABLE)].filter(element => canFocus(element));
    const following = controls.find(control => place.contains(control)
        || (place.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
    const around = container.parentElement?.closest(FOCUSABLE);
    return following ?? controls.at(-1) ?? (around && canFocus(around) ? around : dialogFocus(container));
}

/**
 * Whether the focus was lost: on the page's body, or still on an element that went or can't have it
 * @param focused - Element that had the focus before the update
 * @returns True when the focus has to be put back
 */
function isFocusLost(focused: Element): boolean {
    const now = document.activeElement;
    return now === null || now === document.body || (now === focused && !(focused.isConnected && canFocus(focused)));
}

/**
 * Run an update that redraws a container and keep the keyboard focus in it:
 * when the update removed or disabled the focused element and nothing else
 * took the focus, focus the element that took its place (see the module)
 * @param container - Element whose content the update redraws
 * @param update - The redraw
 */
export function keepingFocus(container: Element, update: () => void): void {
    const focused = document.activeElement;
    if (!focused || focused === container || !container.contains(focused)) {
        update();
        return;
    }
    const place = placeOf(container, focused);
    update();
    if (!isFocusLost(focused)) { return; }
    const reached = follow(container, place.path);
    for (const { depth, top, left } of place.scrolled) {
        reached[depth]?.scrollTo(left, top);
    }
    findTarget(container, reached.at(-1) ?? container)?.focus({ preventScroll: true });
}
