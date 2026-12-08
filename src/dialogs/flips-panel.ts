/**
 * Body of the Flips dialog: profitable buy-here, sell-there round trips, each
 * card told as one trip (valuation/flip-story.ts): buy N at shop A for a
 * total, sell them at shop B for a total, the profit, all in one unit; with a
 * one-click "add both to cart". The same deal at several pairs of places is
 * one card (valuation/flip-groups.ts) with a "×3" and the nearest pair.
 *
 * @module dialogs/flips-panel
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { replaceContent } from '../rendering/render.js';
import type { Trade } from '../types.js';
import { type FlipGroup, groupFlips } from '../valuation/flip-groups.js';
import { type FlipStep, type FlipStory, formatFlipAmount, formatFlipProfit } from '../valuation/flip-story.js';
import type { Flip } from '../valuation/flips.js';
import { type FlipAlertDeps, renderFlipAlertBar } from './flip-alert-bar.js';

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
    /** The flip alert's switch (ADR-044) */
    alert: FlipAlertDeps;
}

function formatDistance(blocks: number): string {
    return blocks < 1000 ? `${String(Math.round(blocks))} blocks` : `${(blocks / 1000).toFixed(1)}k blocks`;
}

/**
 * One step of the trip: what to do where, and the money it moves. The
 * shop's own lot ("108 × 16 Emerald block for 1 Diamond") is in the tooltip.
 * @param step - The step of the story
 * @param total - Total paid or received, e.g. "− 7 Diamond block"
 * @param leg - Which leg, for the shop link's click handler
 * @param index - Flip index, for the click handler
 * @returns Step template
 */
function buildStep(step: FlipStep, total: string, leg: 'buy' | 'sell', index: number): TemplateResult {
    return html`<li class="flip-step">
        <span class="flip-step-no" aria-hidden="true">${leg === 'buy' ? '1' : '2'}</span>
        <span class="flip-step-text">${step.action} at <button type="button" class="flip-shop" data-flip="${index}" data-leg="${leg}" title="${step.shopTitle} · show on map">${step.shop}</button></span>
        <span class="flip-step-money flip-step-money--${leg}" title="The shop's trade: ${step.detail}">${total}</span>
    </li>`;
}

function buildItem(trade: Trade, story: FlipStory): TemplateResult {
    const label = trade.resultLabel !== undefined && trade.resultTypeName === undefined
        ? html`<span class="item-label">“${trade.resultLabel}”</span>`
        : nothing;
    // The table's enchantment badge, drawn here: importing it would add an export to the initial chunk
    const enchantments = trade.enchantments ?? [];
    const enchants = enchantments.length === 0
        ? nothing
        : html`<span class="item-enchants" title="Enchantments: ${enchantments.map(enchantment => enchantment.label).join(', ')}">${enchantments.map(enchantment => enchantment.short).join(' · ')}</span>`;
    return html`<span class="flip-item" title="${story.item}"><span class="flip-item-name">${story.item}</span>${label}${enchants}</span>`;
}

function buildCard(group: FlipGroup, index: number, inCart: boolean): TemplateResult {
    const { story, nearest: flip } = group;
    const pairs = group.flips.length;
    const profit = formatFlipProfit(story);
    const { percent } = story.profit;
    const meta = [pairs > 1 ? `${formatDistance(flip.distance)} apart · nearest of ${String(pairs)}` : `${formatDistance(flip.distance)} apart`];
    if (story.leftover) { meta.push(`${formatFlipAmount(story.leftover)} left over`); }
    const count = pairs > 1
        ? html`<span class="flip-count" title="${String(pairs)} shop pairs with the same deal"><span aria-hidden="true">×${String(pairs)}</span><span class="visually-hidden">${String(pairs)} shop pairs with the same deal</span></span>`
        : nothing;
    return html`<li class="flip-card">
        <div class="flip-head">
            ${buildItem(flip.buy.trade, story)}
            <span class="flip-gain">
                <span class="flip-profit" title="Profit per trip, after paying for everything bought">${profit}</span>
                ${count}
                <span class="flip-percent" title="Sells for ${String(percent)}% more than it costs">+${String(percent)}%</span>
            </span>
        </div>
        <ol class="flip-steps">
            ${buildStep(story.buy, `− ${formatFlipAmount(story.buy.pay)}`, 'buy', index)}
            ${buildStep(story.sell, `+ ${formatFlipAmount(story.sell.get)}`, 'sell', index)}
        </ol>
        ${story.note === undefined ? nothing : html`<p class="flip-note" title="${story.note}">≈ Paid and paid out in different currencies</p>`}
        <div class="flip-foot">
            <span class="flip-meta">${meta.join(' · ')}</span>
            <button type="button" class="dialog-button flip-add" data-flip="${index}"
                title="${pairs > 1 ? 'Adds the nearest pair' : nothing}"
                aria-label="${pairs > 1 ? 'Add the nearest pair of trades to the cart' : 'Add both trades to the cart'}"
                ?disabled=${inCart}>${inCart ? '✓ In cart' : '+ Cart'}</button>
        </div>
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
    const groups = groupFlips(deps.getFlips()).slice(0, MAX_FLIPS_SHOWN);
    const list = groups.length === 0
        ? html`<p class="muted flips-empty">No flips right now. Check back after the next shop update.</p>`
        : html`<p class="flips-intro">Each card is one trip: buy at the first shop, sell at the second, keep the difference. Within stock.</p>
            <ul class="flip-list">${groups.map((group, index) => buildCard(group, index, deps.isInCart(group.nearest)))}</ul>`;
    replaceContent(panel, html`<div class="flips-alert"></div>${list}`);
    const alertBar = panel.querySelector<HTMLElement>('.flips-alert');
    if (alertBar) { renderFlipAlertBar(alertBar, deps.alert); }
    if (groups.length === 0) { return; }

    panel.addEventListener('click', event => {
        if (!(event.target instanceof Element)) { return; }
        const button = event.target.closest<HTMLButtonElement>('button[data-flip]');
        const flip = groups[Number(button?.dataset['flip'])]?.nearest;
        if (!button || !flip) { return; }

        if (button.classList.contains('flip-add')) {
            deps.addToCart(flip);
            button.textContent = '✓ In cart';
            button.disabled = true;
            return;
        }
        deps.openShop(button.dataset['leg'] === 'buy' ? flip.buy.trade : flip.sell.trade);
    });
}
