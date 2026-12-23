/**
 * Chains tab of the Flips dialog (ADR-047): sequences of trades at different
 * shops that turn a currency into more. The scan of every likely start runs
 * in the background behind a progress bar, and the most profitable chains
 * found so far show as it goes; Refresh starts it again. A card reads like a
 * flip's: its profit and "+ Cart" first, then numbered steps that read
 * give → get at a shop.
 *
 * @module dialogs/chains-panel
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { currencyDisplayName } from '../formatting.js';
import { cartAddButtonTemplate } from '../rendering/cart-add-button.js';
import { icon } from '../rendering/icons.js';
import { renderTemplate } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import type { Trade } from '../types.js';
import type { Chain, ChainLeg, Holding } from '../valuation/chain-model.js';
import type { ChainScanStep } from '../valuation/chain-scan.js';
import { formatInDiamonds, formatMultiplier } from '../valuation/rate-presentation.js';

/** A chain scan over the current shop data */
export interface ChainSearch {
    /** Whether an item is a currency, to show it by its plain name */
    readonly isCurrency: (name: string) => boolean;
    /** Emerald value of a diamond: gains are shown in diamonds, what players count in */
    readonly diamondValue: number | undefined;
    /**
     * Watch the scan of every likely start: the listener hears its progress
     * and best chains as it goes (at once when it has some), until unwatched.
     * The scan starts with the first watcher and runs on without one.
     */
    readonly watch: (listener: (step: ChainScanStep) => void) => () => void;
    /** Scan again from the start, for the same watchers */
    readonly refresh: () => void;
}

/** Dependencies from the host module */
export interface ChainsPanelDeps {
    /** The scan, or undefined before the first data load */
    readonly getSearch: () => ChainSearch | undefined;
    /** Put every leg in the cart with its number of uses */
    readonly addToCart: (chain: Chain) => void;
    /** Whether every leg is already in the cart */
    readonly isInCart: (chain: Chain) => boolean;
    /** Open a shop on the map */
    readonly openShop: (trade: Trade) => void;
}

interface PanelState {
    readonly deps: ChainsPanelDeps;
    readonly search: ChainSearch;
    readonly status: HTMLElement;
    readonly results: HTMLElement;
    /** The chains on screen */
    chains: readonly Chain[];
}

function formatHolding({ amount, name }: Holding, search: ChainSearch): string {
    const shown = search.isCurrency(name) ? currencyDisplayName(name) : name;
    return `${amount.toLocaleString('en-US')} ${shown}`;
}

function formatDistance(blocks: number): string {
    return blocks < 1000 ? `${String(Math.round(blocks))} blocks` : `${(blocks / 1000).toFixed(1)}k blocks`;
}

/**
 * The running multiplier after a leg that ends in a currency: what the chain
 * is worth by then, as a multiple of the start
 * @param gain - Emerald value gained so far, or undefined
 * @param startValue - Emerald value of the start
 * @returns Badge template, or an empty cell for a leg that ends in goods (the badges keep one column)
 */
function buildGain(gain: number | undefined, startValue: number): TemplateResult {
    if (gain === undefined) { return html`<span class="chain-step-gain"></span>`; }
    return html`<span class="chain-step-gain"><span class="chain-gain ${gain < 0 ? 'chain-gain--down' : ''}" title="Worth this many times what you started with, so far">${formatMultiplier(startValue + gain, startValue)}</span></span>`;
}

/**
 * One step, give → get, then the shop, as a flip's steps read; the running
 * multiplier in a column of its own. The trade's number of uses is in the tooltip.
 * @param leg - The step
 * @param index - Its place in the chain
 * @param state - Panel
 * @param startValue - Emerald value of the start, for the running multiplier
 * @returns Step template
 */
function buildLeg(leg: ChainLeg, index: number, state: PanelState, startValue: number): TemplateResult {
    const line = { give: formatHolding(leg.paid, state.search), get: formatHolding(leg.got, state.search) };
    const { trade } = leg;
    const shop = trade.shopName ?? trade.shopOwner ?? `${String(trade.x)}, ${String(trade.z)}`;
    const shopTitle = trade.shopOwner && trade.shopName ? `${shop} by ${trade.shopOwner}` : shop;
    return html`<li class="flip-step">
        <span class="flip-step-no" aria-hidden="true">${index + 1}</span>
        <span class="flip-step-text"><span class="flip-step-trade" title="Use this trade ${leg.uses} times">${tradeLineTemplate(line)}</span>
            <span class="flip-step-shop">at <button type="button" class="flip-shop" title="${shopTitle} · show on map" @click=${() => { state.deps.openShop(trade); }}>${shop}</button></span></span>
        ${buildGain(leg.gain, startValue)}
    </li>`;
}

/**
 * The profit first (what the list is ranked by), then the multiple
 * @param chain - Chain
 * @param search - Diamond value and names
 * @returns Template
 */
function buildProfit(chain: Chain, search: ChainSearch): TemplateResult {
    const { diamondValue } = search;
    const endValue = chain.startValue + chain.profit;
    const title = `Start: ${formatHolding(chain.start, search)} (${formatInDiamonds(chain.startValue, diamondValue)}). `
        + `End: worth ${formatInDiamonds(endValue, diamondValue)}, currencies counted at what shops pay for them.`;
    return html`<span class="flip-gain" title="${title}">
        <span class="flip-profit">${formatInDiamonds(chain.profit, diamondValue)} profit</span>
        <span class="chain-multiplier">${formatMultiplier(endValue, chain.startValue)}</span>
    </span>`;
}

function buildCard(chain: Chain, state: PanelState): TemplateResult {
    const inCart = state.deps.isInCart(chain);
    const leftovers = chain.leftovers.map(holding => formatHolding(holding, state.search)).join(', ');
    // What it starts with and ends in are the first step's give and the last step's get
    const meta = `${String(chain.legs.length)} trades · ${formatDistance(chain.distance)}`;
    const addButton = cartAddButtonTemplate({
        inCart,
        className: 'flip-add',
        label: `Add all ${String(chain.legs.length)} trades to the cart`,
        add: () => { state.deps.addToCart(chain); renderResults(state, undefined); },
    });
    return html`<li class="flip-card chain-card">
        <div class="flip-head">
            ${buildProfit(chain, state.search)}
            ${addButton}
        </div>
        <ol class="flip-steps chain-steps">${chain.legs.map((leg, index) => buildLeg(leg, index, state, chain.startValue))}</ol>
        ${leftovers ? html`<p class="flip-note" title="Left over along the way, counted in the profit when it is a currency">Left over: ${leftovers}</p>` : nothing}
        <p class="flip-meta">${meta}</p>
    </li>`;
}

/**
 * Show the chains found so far
 * @param state - Panel
 * @param chains - Chains to show, or undefined to show the last ones again
 */
function renderResults(state: PanelState, chains: readonly Chain[] | undefined): void {
    if (chains) { state.chains = chains; }
    renderTemplate(state.chains.length === 0
        ? nothing
        : html`<ul class="flip-list chain-list">${state.chains.map(chain => buildCard(chain, state))}</ul>`, state.results);
}

function statusTemplate(step: ChainScanStep, search: ChainSearch): TemplateResult {
    const count = step.chains.length;
    const found = `${String(count)} chain${count === 1 ? '' : 's'}`;
    const refresh = html`<button type="button" class="icon-button chains-refresh" title="Search again" aria-label="Search again" @click=${() => { search.refresh(); }}>${icon('refresh')}</button>`;
    if (!step.done) {
        return html`<progress class="chains-progress" max="${step.total}" value="${step.searched}" aria-label="Search progress"></progress>
            <span class="chains-status-text">Searching ${String(Math.floor(step.searched))} of ${String(step.total)} starts · ${found}</span>${refresh}`;
    }
    if (count === 0) { return html`<span class="chains-status-text">No chain gains 2 diamonds or more right now.</span>${refresh}`; }
    return html`<span class="chains-status-text">${found}, most profit first</span>${refresh}`;
}

/**
 * Show the scan's progress and, whenever the best chains change, the cards;
 * stop watching once the panel is gone
 * @param state - Panel
 * @returns Stops watching (the panel drawn again)
 */
function watchScan(state: PanelState): () => void {
    const stop = state.search.watch((step) => {
        if (!state.results.isConnected) {
            stop();
            return;
        }
        renderTemplate(statusTemplate(step, state.search), state.status);
        if (step.chains !== state.chains) { renderResults(state, step.chains); }
    });
    return stop;
}

/**
 * The scan each chains panel watches, and stops watching when the panel is
 * drawn again: the panel is kept between openings (ADR-066 §7), so it owns
 * one subscription at a time (its buttons' handlers are in the templates)
 */
const watching = new WeakMap<HTMLElement, () => void>();

/**
 * Render the chains panel and scan every likely start for the best chains
 * (ADR-047): no input, results show as they are found. Drawn in place: when
 * the dialog opens again on the same shop data, the scan already ran and its
 * cards stay where they were, scrolled as they were
 * @param panel - Panel element
 * @param deps - Host callbacks
 */
export function renderChainsPanel(panel: HTMLElement, deps: ChainsPanelDeps): void {
    watching.get(panel)?.();
    watching.delete(panel);
    const search = deps.getSearch();
    if (!search) {
        renderTemplate(html`<p class="muted flips-empty">No trades to chain yet. Check back after the next shop update.</p>`, panel);
        return;
    }

    renderTemplate(html`<p class="chains-intro">Starts from diamonds, emerald blocks, Bb coins, bank notes, Sota, inactivity tickets or certificates worth 1 to 64 diamonds, or a playtime certificate or netherite ingot. Trade at each shop in order; ×3 means you end with 3 times the value you started with.</p>
        <div class="chains-status" role="status"></div>
        <div class="chains-results"></div>`, panel);

    const status = panel.querySelector<HTMLElement>('.chains-status');
    const results = panel.querySelector<HTMLElement>('.chains-results');
    if (!status || !results) { return; }
    watching.set(panel, watchScan({ deps, search, status, results, chains: [] }));
}
