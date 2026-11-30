/**
 * Small DOM helpers shared by the UI modules.
 *
 * @module rendering/dom
 */

/**
 * Get a DOM element by ID, throwing if not found.
 * @param id - DOM element ID to find (without the # prefix)
 * @throws Error if element not found
 * @returns The found element cast to the specified type
 */
export function getElement<T extends HTMLElement = HTMLElement>(id: string): T {
    const element = document.querySelector<T>(`#${id}`);
    if (!element) { throw new Error(`Element #${id} not found`); }
    return element;
}
