/**
 * Body of the Flips dialog: profitable buy-here, sell-there round trips, each
 * card told as one trip (valuation/flip-story.ts): the profit and "+ Cart"
 * first, then two steps that read give → get ("7 Diamond block → 1,728
 * Emerald block at ORES", "1,728 Emerald block → 12 Diamond block at Money
 * Talks"), all money in one unit. The same deal at several pairs of
 * places is one card (valuation/flip-groups.ts) with a "×3" and the nearest
 * pair. The alert's bell is in the header (flip-alert-toggle.ts).
 *
 * @module dialogs/flips-panel
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { cartAddButtonTemplate } from '../rendering/cart-add-button.js';
import { renderTemplate } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import { blockConversionsStore } from '../stores/block-conversions-store.js';
import type { Trade } from '../types.js';
import { type FlipGroup, groupFlips } from '../valuation/flip-groups.js';
import { type FlipStep, formatFlipAmount, formatFlipProfit } from '../valuation/flip-story.js';
import type { Flip } from '../valuation/flips.js';

/** Most flips listed; the rest are rarely worth a trip */
const MAX_FLIPS_SHOWN = 50;

/** Dependencies from the host module */
export interface FlipsPanelDeps {
    /** Current flips, best first */
    getFlips: () => readonly Flip[];
    /** Put both legs in the cart with the trip's quantities */
    addToCart: (flip: Flip) => void;
    /** Whether both legs are already in the cart */
    isInCart: (flip: Flip) => boolean;
    /** Open a shop on the map */
    openShop: (trade: Trade) => void;
}

function formatDistance(blocks: number): string {
    return blocks < 1000 ? `${String(Math.round(blocks))} blocks` : `${(blocks / 1000).toFixed(1)}k blocks`;
}

/**
 * What the table shows after the item's name: the name the seller gave it
 * (unless the title already holds it) and the enchantment badge, drawn here:
 * importing the table's would add an export to the initial chunk. Shared
 * with the Bargains tab (bargains-panel.ts).
 * @param trade - The trade that sells the item
 * @returns The label and badge, each after a space
 */
export function itemExtras(trade: Trade): TemplateResult {
    const label = trade.resultLabel !== undefined && trade.resultTypeName === undefined
        ? html` <span class="item-label" title="Name the seller gave it">“${trade.resultLabel}”</span>`
        : nothing;
    const enchantments = trade.enchantments ?? [];
    const enchants = enchantments.length === 0
        ? nothing
        : html` <span class="item-enchants" title="Enchantments: ${enchantments.map(enchantment => enchantment.label).join(', ')}">${enchantments.map(enchantment => enchantment.short).join(' · ')}</span>`;
    return html`${label}${enchants}`;
}

/** One step of a card */
interface StepOptions {
    /** The step of the story */
    readonly step: FlipStep;
    /** Which leg, for the shop link's click handler */
    readonly leg: 'buy' | 'sell';
    /** Flip index, for the click handler */
    readonly index: number;
    /** Step 1: the item's label and badge after its name */
    readonly extras?: TemplateResult;
}

/**
 * One step of the trip, give → get, then the shop: the amounts are in the
 * flow, so there is no money column (the profit heads the card). The
 * shop's own lot ("16 Emerald block → 1 Diamond, 108 times") is in the
 * tooltip. The shop stays on the step's line when it fits, else it wraps
 * under it whole.
 * @param options - The step, its leg and flip index, and the item's extras
 * @returns Step template
 */
function buildStep(options: StepOptions): TemplateResult {
    const { step, leg, index, extras } = options;
    const line = { give: formatFlipAmount(step.give), get: formatFlipAmount(step.get) };
    return html`<li class="flip-step">
        <span class="flip-step-no" aria-hidden="true">${leg === 'buy' ? '1' : '2'}</span>
        <span class="flip-step-text"><span class="flip-step-trade" title="The shop's trade: ${step.detail}">${tradeLineTemplate(line, extras ?? nothing)}</span>
            <span class="flip-step-shop">at <button type="button" class="flip-shop" data-flip="${index}" data-leg="${leg}" title="${step.shopTitle} · show on map">${step.shop}</button></span></span>
    </li>`;
}

/**
 * A card's "+ Cart": the nearest pair of shops
 * @param group - The card's flips
 * @param deps - Host callbacks
 * @param redraw - Draws the cards again
 * @returns The button
 */
function addButton(group: FlipGroup, deps: FlipsPanelDeps, redraw: () => void): TemplateResult {
    const many = group.flips.length > 1;
    return cartAddButtonTemplate({
        inCart: deps.isInCart(group.nearest),
        className: 'flip-add',
        title: many ? 'Adds the nearest pair' : undefined,
        label: many ? `Add the nearest pair of trades in ${group.story.item} to the cart` : `Add both trades in ${group.story.item} to the cart`,
        add: () => { deps.addToCart(group.nearest); redraw(); },
    });
}

function buildCard(group: FlipGroup, index: number, addButton: TemplateResult): TemplateResult {
    const { story, nearest: flip } = group;
    const pairs = group.flips.length;
    const { percent } = story.profit;
    const meta = [pairs > 1 ? `${formatDistance(flip.distance)} apart · nearest of ${String(pairs)}` : `${formatDistance(flip.distance)} apart`];
    if (story.leftover) { meta.push(`${formatFlipAmount(story.leftover)} left over`); }
    const count = pairs > 1
        ? html`<span class="flip-count" title="${String(pairs)} shop pairs with the same deal"><span aria-hidden="true">×${String(pairs)}</span><span class="visually-hidden">${String(pairs)} shop pairs with the same deal</span></span>`
        : nothing;
    return html`<li class="flip-card">
        <div class="flip-head">
            <span class="flip-gain">
                <span class="flip-profit" title="Profit per trip, after paying for everything bought">${formatFlipProfit(story)}</span>
                <span class="flip-percent" title="Sells for ${String(percent)}% more than it costs">+${String(percent)}%</span>
                ${count}
            </span>
            ${addButton}
        </div>
        <ol class="flip-steps">
            ${buildStep({ index, step: story.buy, leg: 'buy', extras: itemExtras(flip.buy.trade) })}
            ${buildStep({ index, step: story.sell, leg: 'sell' })}
        </ol>
        ${story.note === undefined ? nothing : html`<p class="flip-note" title="${story.note}">≈ Paid and paid out in different currencies</p>`}
        <p class="flip-meta">${meta.join(' · ')}</p>
    </li>`;
}

/**
 * Render the flips list into its panel: one card per group of flips that
 * read alike (valuation/flip-groups.ts), whose links and "+ Cart" take the
 * nearest pair of shops.
 * @param panel - Panel element (its content is replaced)
 * @param deps - Host callbacks
 */
export function renderFlipsPanel(panel: HTMLElement, deps: FlipsPanelDeps): void {
    const groups = groupFlips(deps.getFlips(), blockConversionsStore.get()).slice(0, MAX_FLIPS_SHOWN);
    if (groups.length === 0) {
        renderTemplate(html`<p class="muted flips-empty">No flips right now. Check back after the next shop update.</p>`, panel);
        return;
    }
    // Drawn again in place, from the same flips, when a card's trades go in the cart
    const redraw = (): void => {
        renderTemplate(html`<ul class="flip-list">${groups.map((group, index) => buildCard(group, index, addButton(group, deps, redraw)))}</ul>`, panel);
    };
    redraw();

    panel.addEventListener('click', event => {
        if (!(event.target instanceof Element)) { return; }
        const button = event.target.closest<HTMLButtonElement>('button[data-flip]');
        const flip = groups[Number(button?.dataset['flip'])]?.nearest;
        if (!button || !flip) { return; }
        deps.openShop(button.dataset['leg'] === 'buy' ? flip.buy.trade : flip.sell.trade);
    });
}
