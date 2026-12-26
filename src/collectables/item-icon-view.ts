/**
 * Items drawn as the game draws them in the inventory (ADR-057): a flat
 * item's layers at its pixels, a block as a small cube of its top and two
 * sides, the enchantment glint over what is enchanted (masked to the
 * item's shape), and names and lore in the game's colours and styles
 * (obfuscated letters scrambled). The textures come in as `data:` URLs from
 * texture-loader.ts. Lazy, with the Collectables page.
 *
 * @module collectables/item-icon-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { TextStyle } from './minecraft-text.js';

/** An item's textures, loaded: flat layers bottom first (layer 0 optionally tinted), or a cube's top, left and right faces */
export type DrawnIcon =
    | { readonly kind: 'flat'; readonly layers: readonly string[]; readonly glint?: string | undefined; readonly tint?: string | undefined }
    | { readonly kind: 'cube'; readonly faces: readonly [string, string, string]; readonly glint?: string | undefined };

/** Letters an obfuscated run cycles through in the game; here one picked per letter */
const SCRAMBLE = 'ABCDEFGHJKMNPQRSTUVWXYZabdeghkmnpqrsuvwxyz0123456789';

/**
 * A CSS `url()` of a `data:` URL
 * @param url - The URL
 * @returns It, quoted
 */
function cssUrl(url: string): string {
    return `url("${url}")`;
}

/**
 * The glint's texture, smooth as the game filters it, inside its box
 * @param glint - The glint texture
 * @returns Template
 */
function glintTextureTemplate(glint: string): TemplateResult {
    return html`<span class="item-glint-texture" style="background-image: ${cssUrl(glint)}"></span>`;
}

/**
 * The glint over a flat item, only where its layers have pixels: the box is
 * masked by the layers at their pixels, the texture inside it smooth
 * @param glint - The glint texture
 * @param layers - The item's layers
 * @returns Template
 */
function glintTemplate(glint: string | undefined, layers: readonly string[]): TemplateResult | typeof nothing {
    if (glint === undefined) { return nothing; }
    const mask = layers.map(layer => cssUrl(layer)).join(', ');
    return html`<span class="item-glint" style="mask-image: ${mask}; -webkit-mask-image: ${mask}">${glintTextureTemplate(glint)}</span>`;
}

/**
 * The glint over a cube's face
 * @param glint - The glint texture, when enchanted
 * @returns Template, or nothing
 */
function faceGlintTemplate(glint: string | undefined): TemplateResult | typeof nothing {
    return glint === undefined ? nothing : html`<span class="item-glint">${glintTextureTemplate(glint)}</span>`;
}

/**
 * A cube's face, with the glint over it
 * @param side - Which face
 * @param texture - Its texture
 * @param glint - The glint texture, when enchanted
 * @returns Template
 */
function faceTemplate(side: 'top' | 'left' | 'right', texture: string, glint: string | undefined): TemplateResult {
    return html`<span class="item-cube-face item-cube-${side}" style="background-image: ${cssUrl(texture)}">${faceGlintTemplate(glint)}</span>`;
}

/**
 * A flat item's layer, optionally multiplied by a tint colour (e.g. a potion's liquid layer)
 * @param texture - Its texture
 * @param tint - CSS hex colour to multiply layer pixels by, or undefined
 * @returns Template
 */
function layerTemplate(texture: string, tint?: string): TemplateResult {
    const url = cssUrl(texture);
    if (tint === undefined) {
        return html`<span class="item-icon-layer" style="background-image: ${url}"></span>`;
    }
    return html`<span class="item-icon-layer item-icon-layer--tinted" style="background-color: ${tint}; background-image: ${url}; mask-image: ${url}; -webkit-mask-image: ${url}"></span>`;
}

/**
 * An item as the inventory shows it, or its first letter while (or when) its textures can't be had
 * @param icon - Its textures, loaded; undefined for none
 * @param name - The item's name, for the letter
 * @returns Template
 */
export function iconTemplate(icon: DrawnIcon | undefined, name: string): TemplateResult {
    if (!icon) { return html`<span class="item-icon-letter" aria-hidden="true">${name.trim().charAt(0).toUpperCase() || '?'}</span>`; }
    if (icon.kind === 'cube') {
        const [top, left, right] = icon.faces;
        return html`<span class="item-cube" aria-hidden="true">${faceTemplate('top', top, icon.glint)}${faceTemplate('left', left, icon.glint)}${faceTemplate('right', right, icon.glint)}</span>`;
    }
    const layers = icon.layers.map((layer, index) => layerTemplate(layer, index === 0 ? icon.tint : undefined));
    return html`${layers}${glintTemplate(icon.glint, icon.layers)}`;
}

/**
 * Obfuscated text as the game shows it at one moment: other letters, spaces kept
 * @param text - The text
 * @returns As many scrambled letters
 */
function scramble(text: string): string {
    return text.replaceAll(/\S/gu, (char: string, offset: number) => SCRAMBLE.charAt(((char.codePointAt(0) ?? 0) * 7 + offset * 13) % SCRAMBLE.length));
}

/**
 * A run's inline style
 * @param run - The run
 * @returns Its CSS declarations
 */
function runStyle(run: TextStyle): string {
    const decorations = [run.underlined ? 'underline' : '', run.strikethrough ? 'line-through' : ''].filter(Boolean);
    return [
        run.color ? `color: ${run.color}` : '',
        run.bold ? 'font-weight: 700' : '',
        run.italic ? 'font-style: italic' : '',
        decorations.length > 0 ? `text-decoration: ${decorations.join(' ')}` : '',
    ].filter(Boolean).join('; ');
}

/**
 * One run, in its colour and style; an obfuscated run scrambled, its real text left out
 * @param run - The run
 * @returns Template
 */
function runTemplate(run: TextStyle): TemplateResult {
    return run.obfuscated
        ? html`<span class="mc-obfuscated" style=${runStyle(run)} aria-hidden="true">${scramble(run.text)}</span>`
        : html`<span style=${runStyle(run)}>${run.text}</span>`;
}

/**
 * Formatted text: each run in its colour and style
 * @param runs - The runs
 * @returns Template
 */
export function formattedTemplate(runs: readonly TextStyle[]): TemplateResult {
    const parts = runs.map(run => runTemplate(run));
    return html`${parts}`;
}
