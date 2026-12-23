/**
 * DOM rendering with lit-html templates.
 *
 * Values interpolated into an `html` template are inserted as text or
 * attribute values, never parsed as markup, so names from the shop feed
 * cannot inject HTML. Use these helpers instead of assigning `innerHTML`.
 *
 * @module rendering/render
 */

import { render, type TemplateResult } from 'lit-html';

import { loadOnceKeeping } from '../app/load-once.js';

/**
 * The focus keeper (focus-keeper.ts, ADR-066), loaded on demand (ADR-021):
 * the first render doesn't need it, so the first redraw starts loading it
 */
const focusKeeper = loadOnceKeeping(() => import('./focus-keeper.js'));

/**
 * Run a redraw of a container, keeping the keyboard focus in it once the focus keeper is in:
 * what the helpers below run their rendering through, and the way for code that builds its
 * elements itself (the virtual list's rows) to redraw them
 * @param container - Element the update redraws
 * @param update - The redraw
 */
export function keepFocusThrough(container: Element, update: () => void): void {
    const keeper = focusKeeper.loaded();
    if (keeper) {
        keeper.keepingFocus(container, update);
        return;
    }
    focusKeeper.load().catch(() => { /* redraws still work, only without keeping the focus */ });
    update();
}

/** Anything that looks like a tag; split on it, so every other index of the parts is a tag */
const TAG = /(?<tag><[^<>]*>)/;

/**
 * The only tags the default policy lets through: plain `div`/`span` elements with a class
 * at most, which is what Leaflet's zoom buttons and the app's marker icons
 * (`divIcon({ html })`) are made of.
 */
const ALLOWED_TAGS = [
    /^<\/(?:div|span)>$/,
    /^<(?:div|span)(?: class="[\w -]*")?>$/,
    /^<span aria-hidden="true">$/,
];

function escapeAngleBrackets(text: string): string {
    return text.replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/**
 * Escape angle brackets in a markup string, except in {@link ALLOWED_TAGS}.
 * @param value - String a library assigns to a markup sink such as `innerHTML`
 * @returns The string, which can only add the allowed elements
 *
 * @example
 * restrictMarkup('<img src=x onerror=1>') // '&lt;img src=x onerror=1&gt;'
 */
export function restrictMarkup(value: string): string {
    return value.split(TAG)
        .map((part, index) => (index % 2 === 1 && ALLOWED_TAGS.some(allowed => allowed.test(part)) ? part : escapeAngleBrackets(part)))
        .join('');
}

/** The part of the Trusted Types API used here (not in TypeScript's DOM typings) */
interface TrustedTypesApi {
    createPolicy: (name: string, rules: { createHTML: (value: string) => string }) => unknown;
}

/**
 * Markup sinks are locked down by the page's CSP (`require-trusted-types-for`),
 * which allows the `lit-html` policy and this default policy. The default
 * policy only serves code that assigns `innerHTML` strings (Leaflet's zoom
 * buttons, marker icons), through {@link restrictMarkup}.
 */
function registerDefaultTrustedTypesPolicy(): void {
    try {
        const { trustedTypes } = globalThis as { trustedTypes?: TrustedTypesApi };
        trustedTypes?.createPolicy('default', { createHTML: restrictMarkup });
    } catch {
        // A default policy exists already, or the page's CSP does not list it
    }
}

registerDefaultTrustedTypesPolicy();

/**
 * Replace an element's content with a rendered template.
 *
 * Behaves like assigning `innerHTML`: the template is rendered into a fresh
 * fragment every time instead of being diffed into the element. lit's own
 * `render(template, element)` keeps state on the element, which goes stale
 * when other code (a virtual list, `replaceChildren()`) also changes its
 * children. The keyboard focus stays in the content (`keepingFocus()`).
 * @param container - Element whose children are replaced
 * @param template - Template to render
 */
export function replaceContent(container: Element, template: TemplateResult): void {
    keepFocusThrough(container, () => {
        const fragment = document.createDocumentFragment();
        render(template, fragment);
        container.replaceChildren(fragment);
    });
}

/**
 * Render a template into an element that only this template fills, diffed
 * into what it drew last time (lit's `render()`), keeping the keyboard focus
 * in it when the focused element goes (`keepingFocus()`). The way to use
 * lit's `render()`: lint allows it only here.
 * @param template - Template to render (or `nothing`)
 * @param container - Element (or fragment) the template owns
 */
export function renderTemplate(template: unknown, container: HTMLElement | DocumentFragment): void {
    if (container instanceof DocumentFragment) {
        render(template, container);
        return;
    }
    keepFocusThrough(container, () => { render(template, container); });
}

/**
 * Render a template into a new span, for APIs that take an element rather
 * than markup (Leaflet icons and tooltips). A span keeps inline content inline.
 * @param template - Template to render
 * @returns The span with the rendered template inside
 */
export function renderToElement(template: TemplateResult): HTMLElement {
    const element = document.createElement('span');
    render(template, element);
    return element;
}
