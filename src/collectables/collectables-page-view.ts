/**
 * The Collectables page drawn (ADR-057): its bar (✕, title and count, search,
 * kind, order) and its rows, in the site's own style, grouped by kind: per
 * collectable the item as the game draws it, its name, its lore (with the
 * colours its own codes give it) and real enchantments, and one quiet button
 * to its trades. The item's picture is drawn into its slot later
 * (item-icon-view.ts), once its row is in view. What the controls do comes
 * from the page (collectables-page.ts).
 *
 * @module collectables/collectables-page-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { getEnchantmentLabel } from '../enchantments.js';
import { icon } from '../rendering/icons.js';
import type { Collectable, CollectablePlace } from './collectable-items.js';
import { type CollectableGroup, type CollectableSort, describePlace, type KindFilter, KINDS, type PageState, parseSort, SORTS } from './collectables-page-state.js';
import { formattedTemplate } from './item-icon-view.js';
import { parseFormatted, type TextStyle } from './minecraft-text.js';

/** The page's scrolling body, which holds the rows */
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
    /** e.g. "178", or "12 of 178" */
    readonly count: string;
    readonly kindCounts: Readonly<Record<KindFilter, number>> | undefined;
    readonly leave: () => void;
    readonly search: (query: string) => void;
    readonly chooseKind: (kind: KindFilter) => void;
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
 * The kind filter: one chip per kind that has collectables, with its count
 * @param bar - What the bar shows and does
 * @returns Template
 */
function kindsTemplate(bar: PageBar): TemplateResult | typeof nothing {
    const counts = bar.kindCounts;
    if (!counts) { return nothing; }
    const chips = [{ value: 'all' as const, label: 'All' }, ...KINDS].filter(kind => counts[kind.value] > 0);
    return html`<div class="dialog-chips collectables-kinds" role="radiogroup" aria-label="Kind">
        ${chips.map(kind => html`<button type="button" role="radio" class="dialog-chip"
            aria-checked=${kind.value === bar.state.kind ? 'true' : 'false'}
            @click=${() => { bar.chooseKind(kind.value); }}>${kind.label} <span class="dialog-chip-count">${counts[kind.value]}</span></button>`)}
    </div>`;
}

/**
 * The page's bar
 * @param bar - What it shows and does
 * @returns Template
 */
export function barTemplate(bar: PageBar): TemplateResult {
    const onSort = (event: Event): void => {
        if (event.currentTarget instanceof HTMLSelectElement) { bar.chooseSort(parseSort(event.currentTarget.value)); }
    };
    return html`<div class="collectables-page-row">
            <button type="button" class="icon-button collectables-back" title="Back to the trades (Esc)" aria-label="Back to the trades" @click=${() => { bar.leave(); }}>${icon('close')}</button>
            <h1 id="collectables-page-title" class="collectables-page-title">Collectables<span class="collectables-page-count">${bar.count}</span></h1>
            <input type="search" class="dialog-input collectables-search" placeholder="Search names and lore…" aria-label="Search collectables"
                .value=${bar.state.query} @input=${(event: Event) => { if (event.currentTarget instanceof HTMLInputElement) { bar.search(event.currentTarget.value); } }}>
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
 * The page's frame: its bar and its scrolling body, both drawn later
 * @returns Template
 */
export function frameTemplate(): TemplateResult {
    return html`<header class="collectables-page-bar"></header><div class="collectables-page-body" tabindex="-1"></div>`;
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
    return html`<section class="collectables-group" aria-label=${group.label}>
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
