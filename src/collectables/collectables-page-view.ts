/**
 * The Collectables view drawn (ADR-057, ADR-058): its bar (In shops or Also
 * unsold, each with its count, the order) and its rows, in the
 * site's own style, grouped by what they are for (collectable-groups.ts) under titles that
 * stick under the search: per collectable the item as the game
 * draws it, its name, its lore (with the colours its own codes give it) and
 * real enchantments, and one quiet button to its trades. Its tab names it and
 * the search fields search it. The item's picture is drawn into its slot
 * later (item-icon-view.ts), once its row is in view. What the controls do
 * comes from the view (collectables-page.ts).
 *
 * @module collectables/collectables-page-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';

import { getEnchantmentLabel } from '../enchantments.js';
import { icon } from '../rendering/icons.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { segmentedTemplate } from '../rendering/segmented-view.js';
import { SHOW_OPTIONS, type ViewShow } from '../views/gallery-filter.js';
import type { Collectable } from './collectable-items.js';
import { type CollectableGroup, type CollectableSort, describePlace, type PageState, SORTS } from './collectables-page-state.js';
import { formattedTemplate } from './item-icon-view.js';
import { parseFormatted, type TextStyle } from './minecraft-text.js';
import { formatPotionEffect } from './potion-effects.js';

/** The view's body, which holds the rows */
export const PAGE_BODY = '.collectables-page-body';

/** A row's item picture slot */
export const ICON_SLOT = '.item-icon';

/** Lore lines a tile shows */
const LORE_LINES = 5;

/** Lore keeps the game's italics, and the site's muted colour where its codes give none */
const PLAIN_LORE = { italic: true } as const;

/** What the bar shows and what its controls do */
export interface PageBar {
    readonly state: PageState;
    /** How many each choice of the switch shows */
    readonly counts: Readonly<Record<ViewShow, number>>;
    /** Why "All" can't be chosen now (a part of the search only shops answer), if it can't */
    readonly unsoldOff: string | undefined;
    readonly chooseShow: (show: ViewShow) => void;
    readonly chooseSort: (sort: CollectableSort) => void;
}

/** What a row's button does */
export interface CardActions {
    /** Leave the page for the item's trades */
    readonly showTrades: (collectable: Collectable) => void;
    /** Show where it was seen on the map, each place titled with its name and drawn as the item: one alone, several at once */
    readonly showPlaces: (collectable: Collectable) => void;
}

/**
 * The view's bar: the filter. The groups are what the items are for, each by name: their titles stick under the
 * search while their rows scroll past, so the bar needs no list of them
 * @param bar - What it shows and does
 * @returns Template
 */
export function barTemplate(bar: PageBar): TemplateResult {
    const off = bar.unsoldOff === undefined ? undefined : new Map<ViewShow, string>([['all', bar.unsoldOff]]);
    const options = SHOW_OPTIONS.map(option => ({ count: bar.counts[option.value], ...option }));
    return html`<div class="collectables-page-row">
            ${segmentedTemplate({ label: 'Show', current: off ? 'shops' : bar.state.show, choose: bar.chooseShow, options, off })}
            ${segmentedTemplate({ label: 'Sort by', options: SORTS, current: bar.state.sort, choose: bar.chooseSort })}
        </div>`;
}

/**
 * What the body says instead of cards
 * @param text - The message
 * @returns Template
 */
export function emptyTemplate(text: string): TemplateResult {
    return html`<p class="collectables-empty">${text}</p>`;
}

/** The placeholder tiles while the collectables load: two rows of a wide page */
const LOADING_TILES = 10;

/**
 * What the body shows while the collectables load: shimmering tiles where
 * they will be, each as tall as a tile with two lines of lore
 * @returns Template
 */
export function loadingTemplate(): TemplateResult {
    const tile = html`<li class="collectable view-placeholder">
        <span class="item-icon"></span>
        <span class="collectable-text"><span class="collectable-name">\u00A0</span><span class="collectable-line">\u00A0</span><span class="collectable-line">\u00A0</span></span>
        <span class="collectable-actions"><span class="collectable-seen">\u00A0</span></span>
    </li>`;
    return html`<div class="collectables-loading" role="status" aria-busy="true">
        <span class="visually-hidden">Loading collectables\u2026</span>
        <ul class="collectables-rows" aria-hidden="true">${Array.from({ length: LOADING_TILES }, () => tile)}</ul>
    </div>`;
}

/**
 * The view's frame: its bar and its body, both drawn later
 * @returns Template
 */
export function frameTemplate(): TemplateResult {
    return html`<div class="collectables-page-bar gallery-bar"></div><div class="collectables-page-body"></div>`;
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
 * The item's custom potion effects (vote potions), formatted like the game's tooltip
 * @param collectable - The collectable
 * @returns Template, or nothing for none
 */
function effectsTemplate(collectable: Collectable): TemplateResult | typeof nothing {
    if (collectable.effects.length === 0) { return nothing; }
    const lines = collectable.effects.slice(0, LORE_LINES).map(effect => html`<span class="collectable-line collectable-enchantments">${formatPotionEffect(effect)}</span>`);
    const more = collectable.effects.length > LORE_LINES ? lineTemplate([{ text: '\u2026' }]) : nothing;
    return html`${lines}${more}`;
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
 * How many trades its button shows, in words
 * @param count - The trades its search lists
 * @returns e.g. "5 trades"
 */
function describeTrades(count: number): string {
    return count === 1 ? '1 trade' : `${String(count)} trades`;
}

/**
 * A quiet button to where the item was seen (an item frame, a display, a
 * placed block): every place at once on the map, with how many places
 * @param collectable - The collectable
 * @param actions - What the button does
 * @returns Template, or nothing when nobody saw where it is
 */
function placesTemplate(collectable: Collectable, actions: CardActions): TemplateResult | typeof nothing {
    const { places } = collectable;
    const [first] = places;
    if (!first) { return nothing; }
    const where = places.length === 1 ? describePlace(first) : `${String(places.length)} places`;
    const them = places.length === 1 ? 'it' : 'them';
    return html`<button type="button" class="collectable-place-button" title="Seen at ${where}: show ${them} on the map"
        aria-label="Where ${collectable.name} was seen: ${where}"
        @click=${() => { actions.showPlaces(collectable); }}>${icon('pin')}<span class="collectable-place-count">${places.length}</span></button>`;
}

/**
 * The quiet button to the item's trades; nothing for one seen in the game that no shop trades
 * @param collectable - The collectable
 * @param actions - What the button does
 * @returns Template, or nothing
 */
function tradesTemplate(collectable: Collectable, actions: CardActions): TemplateResult | typeof nothing {
    const { tradeSearch } = collectable;
    if (collectable.sold.length + collectable.wanted.length === 0 && !collectable.seenInGame) {
        return html`<span class="collectable-seen" title="Rare by nature: no shop trades one and no player's game mod saw one yet">Not seen yet</span>`;
    }
    if (collectable.sold.length + collectable.wanted.length === 0) { return nothing; }
    if (!tradeSearch) {
        return html`<span class="collectable-seen" title="The shops that trade it have none left">Out of stock</span>`;
    }
    const trades = describeTrades(tradeSearch.count);
    const shops = tradeSearch.side === 'buy' ? 'selling' : 'buying';
    return html`<button type="button" class="collectable-trades-button" title="Show the shops ${shops} ${collectable.name}" aria-label="${trades} of ${collectable.name}"
        @click=${() => { actions.showTrades(collectable); }}>${extraIcon('tag')}<span class="collectable-trades-count">${tradeSearch.count}</span></button>`;
}

/**
 * A collectable's row: the item, its name and lore, where it hangs, and one quiet button to its trades
 * @param collectable - The collectable
 * @param actions - What its button does
 * @returns Template
 */
function rowTemplate(collectable: Collectable, actions: CardActions): TemplateResult {
    const places = placesTemplate(collectable, actions);
    const trades = tradesTemplate(collectable, actions);
    return html`<li class="collectable" aria-label=${collectable.name}>
        <span class="item-icon" data-key=${collectable.key}></span>
        <div class="collectable-text">
            <h3 class="collectable-name">${collectable.name}</h3>
            ${loreTemplate(collectable)}
            ${effectsTemplate(collectable)}
            ${enchantmentsTemplate(collectable)}
        </div>
        ${places === nothing && trades === nothing ? nothing : html`<div class="collectable-actions">${places}${trades}</div>`}
    </li>`;
}

/**
 * One category's rows under its divider (a fading line with the category and
 * its count in a pill, sticking under the search while the rows scroll past),
 * or a flat list when ungrouped
 * @param group - The category and its collectables
 * @param actions - What their buttons do
 * @returns Template
 */
function groupTemplate(group: CollectableGroup, actions: CardActions): TemplateResult {
    const rows = repeat(group.items, collectable => collectable.key, collectable => rowTemplate(collectable, actions));
    if (group.label === undefined) {
        return html`<ul class="collectables-rows">${rows}</ul>`;
    }
    return html`<section class="collectables-group" aria-label=${group.label}>
        <h2 class="view-divider collectables-group-title"><span class="view-divider-pill">${group.label}<span class="view-divider-count">${group.items.length}</span></span></h2>
        <ul class="collectables-rows">${rows}</ul>
    </section>`;
}

/**
 * The groups of rows, and where their textures come from. Each group and
 * row is kept by its category and item from one drawing to the next: an
 * item drawn stays drawn
 * @param groups - The categories shown, with their collectables
 * @param actions - What the buttons do
 * @returns Template
 */
export function listTemplate(groups: readonly CollectableGroup[], actions: CardActions): TemplateResult {
    const sections = repeat(groups, group => group.label ?? '', group => groupTemplate(group, actions));
    return html`<div class="collectables-list">${sections}</div>`;
}
