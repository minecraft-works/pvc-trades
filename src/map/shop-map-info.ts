/**
 * Context-menu info sections for map entities (shops, players, bookmarks,
 * placed art/collectables): rendered inside the map right-click / long-press
 * context menu rather than as a floating top overlay.
 *
 * @module map/shop-map-info
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { BookmarkItem } from '../bookmarks/bookmark-item.js';
import { RESULTS_MAP } from '../constants/thresholds.js';
import { getResultTitle } from '../formatting.js';
import { createAddToCartHandler } from '../rendering/cart-button.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import type { DeviationResult } from '../search/deviation.js';
import { isAdminShop, type ShopFilter } from '../search/shop-filter.js';
import type { ShopSummary } from '../search/shop-summary.js';
import type { FilterResult } from '../search/trade-filter.js';
import { describeTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import type { MapContextTarget } from './map-context-actions.js';
import type { ResultShop } from './result-shops.js';

/** Callbacks and lookups for rendering entity info inside the map context menu */
export interface MapContextInfoDeps {
    readonly getShopSummary: (x: number, y: number, z: number, world: string) => ShopSummary | undefined;
    readonly getOwnerSummary: (player: string) => ShopSummary | undefined;
    readonly showShopTrades: (filter: ShopFilter) => void;
    readonly getDeviation: (trade: Trade) => DeviationResult | undefined;
    readonly onEditBookmark?: ((bookmark: BookmarkItem) => void) | undefined;
    readonly onDisableBookmark?: ((bookmark: BookmarkItem) => void) | undefined;
}

/**
 * Render the "All N trades →" button (or "sold out") for a shop or player
 * @param summary - Shop or owner summary
 * @param title - Tooltip text
 * @param onShowTrades - Callback when clicked
 * @returns Template or nothing
 */
function tradesActionTemplate(
    summary: ShopSummary | undefined,
    title: string,
    onShowTrades: (filter: ShopFilter) => void,
): TemplateResult | typeof nothing {
    const filter = summary?.filter;
    if (!summary || !filter) { return nothing; }
    if (summary.tradeCount === 0) {
        return html`<span class="map-shop-sold-out">sold out</span>`;
    }
    const label = summary.tradeCount === 1 ? '1 trade →' : `All ${String(summary.tradeCount)} trades →`;
    return html`<button type="button" role="menuitem" class="map-shop-trades-btn touch-reach" title=${title}
        @click=${() => { onShowTrades(filter); }}>${label}</button>`;
}

/**
 * One matching trade row inside a shop's context menu
 * @param result - Matching trade result
 * @param deviation - Deal %, if known
 * @returns Template
 */
function resultItemTemplate(result: FilterResult, deviation: DeviationResult | undefined): TemplateResult {
    const { trade, displayAmount } = result;
    const displayName = getResultTitle(trade, result.displayName);
    let tone = '';
    if (deviation?.isGood !== undefined) { tone = deviation.isGood ? 'good-deal' : 'bad-deal'; }
    const label = `Add ${displayName} to cart`;
    const line = describeTradeLine(trade, { get: { amount: displayAmount, name: result.displayName } });
    return html`<li>
        <span class="map-result-text trade-line">${tradeLineTemplate(line)}</span>
        <span class="map-result-deal ${tone}">${deviation?.text ?? ''}</span>
        <button type="button" class="map-result-add touch-reach" title="Add to cart" aria-label=${label}
            @click=${createAddToCartHandler(trade)}>+</button>
    </li>`;
}

/**
 * Render a shop's header, "All N trades →" button, and matching trades list
 * @param shop - Shop on the map
 * @param deps - Lookups and callbacks
 * @param closeMenu - Closes the context menu before navigating away
 * @returns Template or nothing
 */
function shopInfoTemplate(shop: ResultShop, deps: MapContextInfoDeps, closeMenu: () => void): TemplateResult | typeof nothing {
    const summary = deps.getShopSummary(shop.x, shop.y, shop.z, shop.world);
    const owner = summary?.shopOwner;
    const onShow = (filter: ShopFilter): void => { closeMenu(); deps.showShopTrades(filter); };
    const shown = shop.results.slice(0, RESULTS_MAP.MAX_SHOP_TRADES);
    const more = shop.results.length - shown.length;
    if (owner === undefined && shown.length === 0) { return nothing; }

    let header: TemplateResult | typeof nothing = nothing;
    if (summary && owner !== undefined) {
        const title = summary.filter?.shop ? `Show only trades from ${summary.filter.shop}` : `Show only trades from shops of ${owner}`;
        const ownerText = isAdminShop(summary) ? 'Admin shop' : `by ${owner}`;
        header = html`<div class="map-context-header">
            ${summary.shopName
                ? html`<strong class="map-shop-name">${summary.shopName}</strong><span class="map-shop-owner">${ownerText}</span>`
                : html`<span class="map-shop-owner">Shop of</span><strong class="map-shop-name">${owner}</strong>`}
            ${tradesActionTemplate(summary, title, onShow)}
        </div>`;
    }
    const moreRow = more > 0 ? html`<li class="map-result-more">and ${String(more)} more</li>` : nothing;
    const list = shown.length > 0
        ? html`<ul class="map-shop-results">
            ${shown.map(result => resultItemTemplate(result, deps.getDeviation(result.trade)))}
            ${moreRow}
        </ul>`
        : nothing;
    return html`<div class="map-context-info">${header}${list}</div>`;
}

function artInfoTemplate(
    target: Extract<MapContextTarget, { readonly kind: 'art' }>,
    closeMenu: () => void,
): TemplateResult {
    let preview: HTMLElement | undefined;
    if (target.draw) {
        preview = document.createElement('span');
        preview.className = 'map-context-art-slot';
        target.draw(preview);
    }
    const open = target.open ? (): void => { closeMenu(); target.open?.(); } : undefined;
    const openTitle = `Open ${target.title}`;
    const previewButton = preview
        ? html`<button type="button" class="map-context-art-preview" title=${openTitle} aria-label=${openTitle} ?disabled=${!open} @click=${open}>${preview}</button>`
        : nothing;
    const openButton = open
        ? html`<button type="button" role="menuitem" class="map-shop-trades-btn touch-reach" @click=${open}>Open</button>`
        : nothing;
    return html`<div class="map-context-info">
        ${previewButton}
        <div class="map-context-header">
            <strong class="map-shop-name">${target.title}</strong>
            ${openButton}
        </div>
    </div>`;
}

/**
 * Render the info & quick-actions header at the top of the map context menu
 * for the right-clicked or long-pressed target (nothing for empty ground).
 * @param target - Right-clicked map target
 * @param deps - Lookups and action callbacks
 * @param closeMenu - Closes the context menu before running an action
 * @returns Template or nothing
 */
export function mapContextInfoTemplate(
    target: MapContextTarget,
    deps: MapContextInfoDeps | undefined,
    closeMenu: () => void,
): TemplateResult | typeof nothing {
    if (!deps || target.kind === 'ground') { return nothing; }
    if (target.kind === 'shop') { return shopInfoTemplate(target.shop, deps, closeMenu); }
    if (target.kind === 'art') { return artInfoTemplate(target, closeMenu); }
    if (target.kind === 'player') {
        const shops = deps.getOwnerSummary(target.name);
        const onShow = (filter: ShopFilter): void => { closeMenu(); deps.showShopTrades(filter); };
        return html`<div class="map-context-info">
            <div class="map-context-header">
                <span class="map-shop-owner">Player</span>
                <strong class="map-shop-name">${target.name}</strong>
                ${tradesActionTemplate(shops, `Show only trades from shops of ${target.name}`, onShow)}
            </div>
        </div>`;
    }
    if (target.kind === 'bookmark') {
        const { bookmark } = target;
        const label = (bookmark.label ?? '').trim();
        const swatchStyle = `--bm-color: ${bookmark.color}`;
        const labelElement = label === '' ? nothing : html`<strong class="map-shop-name">${label}</strong>`;
        return html`<div class="map-context-info">
            <div class="map-context-header">
                <span class="bookmark-swatch" style=${swatchStyle} aria-hidden="true"></span>
                ${labelElement}
                <div class="bookmark-info-actions">
                    <button type="button" role="menuitem" class="map-shop-trades-btn touch-reach"
                        @click=${() => { closeMenu(); deps.onEditBookmark?.(bookmark); }}>Edit</button>
                    <button type="button" role="menuitem" class="map-shop-trades-btn touch-reach"
                        @click=${() => { closeMenu(); deps.onDisableBookmark?.(bookmark); }}>Hide</button>
                </div>
            </div>
        </div>`;
    }
    return html`<div class="map-context-info"><div class="map-context-header"><strong class="map-shop-name">${target.title}</strong></div></div>`;
}
