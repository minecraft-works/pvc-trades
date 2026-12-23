/**
 * Bargains tab of the Opportunities dialog (ADR-059): offers of expensive
 * items and currencies far below what the other owners ask, the most saved
 * first (valuation/bargains.ts). A card reads like a flip's: what it saves
 * and "+ Cart" first, then the trade give → get at its shop, then the usual
 * price it beats.
 *
 * @module dialogs/bargains-panel
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { cartAddButtonTemplate } from '../rendering/cart-add-button.js';
import { renderTemplate } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import { getRealStock } from '../search/shop-filter.js';
import { blockConversionsStore } from '../stores/block-conversions-store.js';
import type { Trade } from '../types.js';
import { type Bargain, describeBargain } from '../valuation/bargains.js';
import { formatInDiamonds } from '../valuation/rate-presentation.js';
import { itemExtras } from './flips-panel.js';

/** Most bargains listed */
const MAX_BARGAINS_SHOWN = 50;

/** The bargains of the current shop data */
export interface BargainList {
    /** Bargains, the most saved first */
    readonly bargains: readonly Bargain[];
    /** Emerald value of a diamond: savings are also shown in diamonds */
    readonly diamondValue: number;
}

/** Dependencies from the host module */
export interface BargainsPanelDeps {
    /** The bargains, or undefined before the first data load */
    readonly getBargains: () => BargainList | undefined;
    /** Put the trade in the cart */
    readonly addToCart: (trade: Trade) => void;
    /** Whether the trade is already in the cart */
    readonly isInCart: (trade: Trade) => boolean;
    /** Open a shop on the map */
    readonly openShop: (trade: Trade) => void;
}

function shopOf(trade: Trade): { readonly shop: string; readonly title: string } {
    const shop = trade.shopName ?? trade.shopOwner ?? `${String(trade.x)}, ${String(trade.z)}`;
    return { shop, title: trade.shopOwner && trade.shopName ? `${shop} by ${trade.shopOwner}` : shop };
}

function plural(count: number, word: string): string {
    return `${String(count)} other ${word}${count === 1 ? '' : 's'}`;
}

function buildCard(bargain: Bargain, list: BargainList, host: { readonly deps: BargainsPanelDeps; readonly redraw: () => void }): TemplateResult {
    const { deps } = host;
    const { trade, owners, samePrice } = bargain;
    const story = describeBargain(bargain, blockConversionsStore.get());
    const inCart = deps.isInCart(trade);
    const { shop, title } = shopOf(trade);
    const inDiamonds = bargain.lot.costName.toLowerCase() === 'diamond' ? undefined : formatInDiamonds(bargain.savingValue, list.diamondValue);
    const stock = getRealStock(trade);
    const meta = [`Usually ${story.usual} at ${plural(owners, owners === 1 ? 'shop' : 'owner')}`];
    if (stock !== undefined) { meta.push(`${stock.toLocaleString('en-US')} in stock`); }
    if (samePrice > 0) { meta.push(`same price at ${plural(samePrice, 'shop')}`); }
    const addButton = cartAddButtonTemplate({
        inCart,
        className: 'flip-add',
        label: `Add ${story.get} at ${shop} to the cart`,
        add: () => { deps.addToCart(trade); host.redraw(); },
    });
    return html`<li class="bargain-card">
        <div class="flip-head">
            <span class="flip-gain">
                <span class="flip-profit" title="What one trade saves against the usual price">Saves ${story.saving}</span>
                <span class="flip-percent" title="${String(story.percent)}% below the usual price">−${String(story.percent)}%</span>
                ${inDiamonds === undefined ? nothing : html`<span class="flip-percent" title="The saving in diamonds, at market value">${inDiamonds}</span>`}
            </span>
            ${addButton}
        </div>
        <p class="bargain-trade">${tradeLineTemplate({ give: story.give, get: story.get }, itemExtras(trade))}
            <span class="flip-step-shop">at <button type="button" class="flip-shop" title="${title} · show on map" @click=${() => { deps.openShop(trade); }}>${shop}</button></span></p>
        <p class="flip-meta" title="The usual price is the median of what the other owners ask, each at their cheapest">${meta.join(' · ')}</p>
    </li>`;
}

/**
 * Render the bargains into their panel
 * @param panel - Panel element (its content is replaced)
 * @param deps - Host callbacks
 */
export function renderBargainsPanel(panel: HTMLElement, deps: BargainsPanelDeps): void {
    const list = deps.getBargains();
    const shown = list?.bargains.slice(0, MAX_BARGAINS_SHOWN) ?? [];
    if (list === undefined || shown.length === 0) {
        renderTemplate(html`<p class="muted flips-empty">No bargains right now. Check back after the next shop update.</p>`, panel);
        return;
    }
    // Drawn again in place, from the same list, when a card's trade goes in the cart
    const redraw = (): void => {
        renderTemplate(html`<ul class="flip-list">${shown.map(bargain => buildCard(bargain, list, { deps, redraw }))}</ul>`, panel);
    };
    redraw();
}
