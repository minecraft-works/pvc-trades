/**
 * The Collectables view drawn (ADR-057, ADR-058): its bar (In shops or Also
 * unsold, each with its count, the order; links to the kinds under it) and
 * its rows, in the
 * site's own style, grouped by kind: per collectable the item as the game
 * draws it, its name, its lore (with the colours its own codes give it) and
 * real enchantments, and one quiet button to its trades. Its tab names it and
 * the search fields search it. The item's picture is drawn into its slot
 * later (item-icon-view.ts), once its row is in view. What the controls do
 * comes from the view (collectables-page.ts).
 *
 * @module collectables/collectables-page-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { getEnchantmentLabel } from '../enchantments.js';
import { icon } from '../rendering/icons.js';
import { segmentedTemplate } from '../rendering/segmented-view.js';
import { SHOW_OPTIONS, type ViewShow } from '../views/gallery-filter.js';
import type { Collectable, CollectableKind, CollectablePlace } from './collectable-items.js';
import { type CollectableGroup, type CollectableSort, describePlace, type PageState, parseSort, SORTS } from './collectables-page-state.js';
import { formattedTemplate } from './item-icon-view.js';
import { parseFormatted, type TextStyle } from './minecraft-text.js';

/** The view's body, which holds the rows */
export const PAGE_BODY = '.collectables-page-body';

/** A row's item picture slot */
export const ICON_SLOT = '.item-icon';

/** Lore lines a row shows */
const LORE_LINES = 8;

/** Lore keeps the game's italics, and the site's muted colour where its codes give none */
const PLAIN_LORE = { italic: true } as const;

/** What the bar shows and what its controls do */
export interface PageBar {
    readonly state: PageState;
    /** How many each choice of the switch shows */
    readonly counts: Readonly<Record<ViewShow, number>>;
    /** The kinds shown, in their order: the links that jump to them */
    readonly kinds: readonly Pick<CollectableGroup, 'kind' | 'label'>[];
    /** Why "Also unsold" can't be chosen now (a part of the search only shops answer), if it can't */
    readonly unsoldOff: string | undefined;
    readonly chooseShow: (show: ViewShow) => void;
    readonly chooseSort: (sort: CollectableSort) => void;
}

/** What a row's button does */
export interface CardActions {
    /** Leave the page for the item's trades */
    readonly showTrades: (collectable: Collectable) => void;
    /** Show an item frame or display it hangs in on the map, titled with its name */
    readonly showPlace: (place: CollectablePlace, title: string) => void;
}

/**
 * A kind's section's id, for the links that jump to it
 * @param kind - The kind
 * @returns The id
 */
function sectionId(kind: CollectableKind): string {
    return `collectables-${kind}`;
}

/**
 * Scroll a kind's section to the top, under the search
 * @param kind - The kind
 */
function jumpTo(kind: CollectableKind): void {
    document.querySelector(`#${sectionId(kind)}`)?.scrollIntoView({ block: 'start' });
}

/**
 * The kinds shown, as quiet links that scroll to their section: the search is
 * the only filter, so they move along the list rather than narrow it
 * @param bar - What the bar shows
 * @returns Template, or nothing for one kind or none
 */
function kindsTemplate(bar: PageBar): TemplateResult | typeof nothing {
    if (bar.kinds.length < 2) { return nothing; }
    return html`<nav class="collectables-kinds" aria-label="Kinds">
        ${bar.kinds.map(kind => html`<button type="button" class="collectables-kind" @click=${() => { jumpTo(kind.kind); }}>${kind.label}</button>`)}
    </nav>`;
}

/**
 * The view's bar
 * @param bar - What it shows and does
 * @returns Template
 */
export function barTemplate(bar: PageBar): TemplateResult {
    const onSort = (event: Event): void => {
        if (event.currentTarget instanceof HTMLSelectElement) { bar.chooseSort(parseSort(event.currentTarget.value)); }
    };
    const off = bar.unsoldOff === undefined ? undefined : new Map<ViewShow, string>([['all', bar.unsoldOff]]);
    const options = SHOW_OPTIONS.map(option => ({ count: bar.counts[option.value], ...option }));
    return html`<div class="collectables-page-row">
            ${segmentedTemplate({ label: 'Show', current: off ? 'shops' : bar.state.show, choose: bar.chooseShow, options, off })}
            <label class="collectables-sort"><span class="collectables-sort-label">Sort</span>
                <select class="dialog-input collectables-sort-select" aria-label="Sort collectables" @change=${onSort}>
                    ${SORTS.map(sort => html`<option value=${sort.value} ?selected=${sort.value === bar.state.sort}>${sort.label}</option>`)}
                </select>
            </label>
        </div>
        ${kindsTemplate(bar)}`;
}

/**
 * What the body says instead of cards
 * @param text - The message
 * @returns Template
 */
export function emptyTemplate(text: string): TemplateResult {
    return html`<p class="collectables-empty">${text}</p>`;
}

/**
 * The view's frame: its bar and its body, both drawn later
 * @returns Template
 */
export function frameTemplate(): TemplateResult {
    return html`<div class="collectables-page-bar"></div><div class="collectables-page-body"></div>`;
}

/**
 * One line of an item's lore or enchantments
 * @param runs - Its text, styled
 * @returns Template
 */
function lineTemplate(runs: readonly TextStyle[]): TemplateResult {
    return html`<span class="collectable-line">${formattedTemplate(runs)}\u200B</span>`;
}

/**
 * The item's real enchantments, as the game's tooltip names them
 * @param collectable - The collectable
 * @returns Template, or nothing for none
 */
function enchantmentsTemplate(collectable: Collectable): TemplateResult | typeof nothing {
    const entries = Object.entries(collectable.item.enchant ?? {});
    // On an item that can't be enchanted the enchantment is only its glint, which the picture shows
    if (entries.length === 0 || collectable.reasons.includes('glint')) { return nothing; }
    const text = entries.map(([id, level]) => getEnchantmentLabel(id, level)).join(' \u00B7 ');
    return html`<span class="collectable-line collectable-enchantments">${text}</span>`;
}

/**
 * The item's lore: in the site's muted text, with the colours its own `§` codes give it
 * @param collectable - The collectable
 * @returns Template, or nothing for none
 */
function loreTemplate(collectable: Collectable): TemplateResult | typeof nothing {
    const lore = collectable.item.lore ?? [];
    if (lore.length === 0) { return nothing; }
    const lines = lore.slice(0, LORE_LINES).map(line => lineTemplate(parseFormatted(line, PLAIN_LORE)));
    const more = lore.length > LORE_LINES ? lineTemplate([{ text: '\u2026' }]) : nothing;
    return html`${lines}${more}`;
}

/**
 * How many trades a collectable has, for its button
 * @param collectable - The collectable
 * @returns e.g. "5 trades"
 */
function describeTrades(collectable: Collectable): string {
    const count = collectable.sold.length + collectable.wanted.length;
    return count === 1 ? '1 trade' : `${String(count)} trades`;
}

/** Most item frames shown on a row: the newest */
const PLACES_SHOWN = 3;

/**
 * A quiet button to where the item hangs
 * @param collectable - The collectable
 * @param place - An item frame or display it was seen in
 * @param actions - What the button does
 * @returns Template
 */
function placeTemplate(collectable: Collectable, place: CollectablePlace, actions: CardActions): TemplateResult {
    const where = describePlace(place);
    return html`<button type="button" class="collectable-place-button" title="Hangs at ${where}: show it on the map" aria-label="Where ${collectable.name} hangs: ${where}"
        @click=${() => { actions.showPlace(place, collectable.name); }}>${icon('pin')}</button>`;
}

/**
 * The quiet button to the item's trades; for one no shop trades, that a game mod saw it
 * @param collectable - The collectable
 * @param actions - What the button does
 * @returns Template
 */
function tradesTemplate(collectable: Collectable, actions: CardActions): TemplateResult {
    if (collectable.sold.length + collectable.wanted.length === 0) {
        return html`<span class="collectable-seen" title="No shop trades it: a player's game mod saw it">Seen in the game</span>`;
    }
    const trades = describeTrades(collectable);
    return html`<button type="button" class="collectable-trades-button" title="Show the trades of ${collectable.name}" aria-label="${trades} of ${collectable.name}"
        @click=${() => { actions.showTrades(collectable); }}>${trades} \u2192</button>`;
}

/**
 * A collectable's row: the item, its name and lore, where it hangs, and one quiet button to its trades
 * @param collectable - The collectable
 * @param actions - What its button does
 * @returns Template
 */
function rowTemplate(collectable: Collectable, actions: CardActions): TemplateResult {
    return html`<li class="collectable" aria-label=${collectable.name}>
        <span class="item-icon" data-key=${collectable.key}></span>
        <div class="collectable-text">
            <h3 class="collectable-name">${collectable.name}</h3>
            ${loreTemplate(collectable)}
            ${enchantmentsTemplate(collectable)}
        </div>
        <div class="collectable-actions">
            ${collectable.places.slice(0, PLACES_SHOWN).map(place => placeTemplate(collectable, place, actions))}
            ${tradesTemplate(collectable, actions)}
        </div>
    </li>`;
}

/**
 * One kind's rows under its title
 * @param group - The kind and its collectables
 * @param actions - What their buttons do
 * @returns Template
 */
function groupTemplate(group: CollectableGroup, actions: CardActions): TemplateResult {
    const rows = group.items.map(collectable => rowTemplate(collectable, actions));
    return html`<section class="collectables-group" id=${sectionId(group.kind)} aria-label=${group.label}>
        <h2 class="collectables-group-title">${group.label}<span class="collectables-group-count">${group.items.length}</span></h2>
        <ul class="collectables-rows">${rows}</ul>
    </section>`;
}

/**
 * The groups of rows, and where their textures come from
 * @param groups - The kinds shown, with their collectables
 * @param actions - What the buttons do
 * @returns Template
 */
export function listTemplate(groups: readonly CollectableGroup[], actions: CardActions): TemplateResult {
    const sections = groups.map(group => groupTemplate(group, actions));
    return html`<div class="collectables-list">${sections}<p class="collectables-credit">Item textures: Minecraft, by Mojang, read from the game's own files.</p></div>`;
}
