/**
 * Chains tab of the Flips dialog (ADR-047): from what the player holds,
 * sequences of trades at different shops that end in a currency worth more.
 * The search runs one leg per frame behind a progress bar, and the best
 * chains found so far show as it goes. A card reads like a flip's: its gain
 * and "+ Cart" first, then numbered steps that read give → get at a shop.
 *
 * @module dialogs/chains-panel
 */

import { html, nothing, render, type TemplateResult } from 'lit-html';

import { currencyDisplayName } from '../formatting.js';
import { replaceContent } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import type { Trade } from '../types.js';
import type { Chain, ChainLeg, ChainSearchStep, Holding } from '../valuation/chains.js';
import { formatInDiamonds, formatMultiplier } from '../valuation/rate-presentation.js';

/** A chain search over the current shop data */
export interface ChainSearch {
    /** Items a chain can start from, currencies first */
    readonly startItems: readonly string[];
    /** Whether an item is a currency, to show it by its plain name */
    readonly isCurrency: (name: string) => boolean;
    /** Emerald value of a diamond: gains are shown in diamonds, what players count in */
    readonly diamondValue: number | undefined;
    /** Search from a holding, one step per leg */
    readonly search: (start: Holding) => Iterable<ChainSearchStep>;
}

/** Dependencies from the host module */
export interface ChainsPanelDeps {
    /** The search, or undefined before the first data load */
    readonly getSearch: () => ChainSearch | undefined;
    /** Put every leg in the cart with its number of uses */
    readonly addToCart: (chain: Chain) => void;
    /** Whether every leg is already in the cart */
    readonly isInCart: (chain: Chain) => boolean;
    /** Open a shop on the map */
    readonly openShop: (trade: Trade) => void;
}

/** What the search starts from until the player picks something else */
const DEFAULT_START: Holding = { name: 'Emerald', amount: 64 };

interface PanelState {
    readonly deps: ChainsPanelDeps;
    readonly search: ChainSearch;
    readonly status: HTMLElement;
    readonly results: HTMLElement;
    /** Increased by every search; an older search stops at its next step */
    run: number;
    /** The chains on screen */
    chains: readonly Chain[];
}

function nextFrame(): Promise<void> {
    return new Promise((resolve) => {
        requestAnimationFrame(() => { setTimeout(resolve, 0); });
    });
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
 * @returns Badge template, or nothing for a leg that ends in goods
 */
function buildGain(gain: number | undefined, startValue: number): TemplateResult | typeof nothing {
    if (gain === undefined) { return nothing; }
    return html` <span class="chain-gain ${gain < 0 ? 'chain-gain--down' : ''}" title="Worth this many times what you started with, so far">${formatMultiplier(startValue + gain, startValue)}</span>`;
}

/**
 * One step, give → get, then the shop, as a flip's steps read. The trade's
 * number of uses is in the tooltip.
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
        <span class="flip-step-text"><span class="flip-step-trade" title="Use this trade ${leg.uses} times">${tradeLineTemplate(line)}</span>${buildGain(leg.gain, startValue)}
            <span class="flip-step-shop">at <button type="button" class="flip-shop" title="${shopTitle} · show on map" @click=${() => { state.deps.openShop(trade); }}>${shop}</button></span></span>
    </li>`;
}

/**
 * The gain in diamonds and as a multiple of the start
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
    const meta = [`${String(chain.legs.length)} trades to ${formatHolding(chain.end, state.search)}`, formatDistance(chain.distance)];
    if (leftovers) { meta.push(`left over: ${leftovers}`); }
    const add = (): void => {
        state.deps.addToCart(chain);
        renderResults(state, undefined);
    };
    return html`<li class="flip-card chain-card">
        <div class="flip-head">
            ${buildProfit(chain, state.search)}
            <button type="button" class="dialog-button flip-add" aria-label="Add all ${String(chain.legs.length)} trades to the cart" ?disabled=${inCart} @click=${add}>${inCart ? '✓ In cart' : '+ Cart'}</button>
        </div>
        <ol class="flip-steps">${chain.legs.map((leg, index) => buildLeg(leg, index, state, chain.startValue))}</ol>
        <p class="flip-meta" title="${meta.join(' · ')}">${meta.join(' · ')}</p>
    </li>`;
}

/**
 * Show the chains found so far
 * @param state - Panel
 * @param chains - Chains to show, or undefined to show the last ones again
 */
function renderResults(state: PanelState, chains: readonly Chain[] | undefined): void {
    if (chains) { state.chains = chains; }
    render(state.chains.length === 0
        ? nothing
        : html`<ul class="flip-list chain-list">${state.chains.map(chain => buildCard(chain, state))}</ul>`, state.results);
}

function statusTemplate(step: ChainSearchStep, start: Holding, search: ChainSearch): TemplateResult {
    const count = step.chains.length;
    const found = `${count} chain${count === 1 ? '' : 's'}`;
    if (!step.done) {
        return html`<progress class="chains-progress" max="${step.maxLegs}" value="${step.legs}" aria-label="Search progress"></progress>
            <span class="chains-status-text">Trade ${step.legs} of ${step.maxLegs} · ${found}</span>`;
    }
    if (count === 0) { return html`<span class="chains-status-text">No chain gains from ${formatHolding(start, search)} right now.</span>`; }
    const lengths = step.chains.map(chain => chain.legs.length);
    const shortest = Math.min(...lengths);
    const longest = Math.max(...lengths);
    const span = shortest === longest ? `${longest}` : `${shortest} to ${longest}`;
    return html`<span class="chains-status-text">${found} from ${formatHolding(start, search)}, ${span} trades long</span>`;
}

async function runSearch(state: PanelState, start: Holding): Promise<void> {
    state.run += 1;
    const run = state.run;
    renderResults(state, []);
    for (const step of state.search.search(start)) {
        if (run !== state.run || !state.results.isConnected) { return; }
        render(statusTemplate(step, start, state.search), state.status);
        renderResults(state, step.chains);
        if (!step.done) { await nextFrame(); }
    }
}

function readStart(form: HTMLFormElement): Holding | undefined {
    const amount = Number.parseInt(form.querySelector<HTMLInputElement>('.chains-amount')?.value ?? '', 10);
    const name = form.querySelector<HTMLSelectElement>('.chains-item')?.value ?? '';
    return amount > 0 && name ? { amount, name } : undefined;
}

/**
 * Render the chains search into its panel and start a search from 64
 * emeralds (or the first item a chain can start from)
 * @param panel - Panel element (its content is replaced)
 * @param deps - Host callbacks
 */
export function renderChainsPanel(panel: HTMLElement, deps: ChainsPanelDeps): void {
    const search = deps.getSearch();
    const firstItem = search?.startItems.find(name => name.toLowerCase() === DEFAULT_START.name.toLowerCase()) ?? search?.startItems[0];
    if (!search || firstItem === undefined) {
        replaceContent(panel, html`<p class="muted flips-empty">No trades to chain yet. Check back after the next shop update.</p>`);
        return;
    }

    replaceContent(panel, html`<form class="chains-form">
            <label class="chains-have" for="chains-amount">I have</label>
            <input id="chains-amount" type="number" class="dialog-input chains-amount" min="1" step="1" inputmode="numeric" required value="${DEFAULT_START.amount}">
            <select class="dialog-input chains-item" aria-label="Item I have">
                ${search.startItems.map(name => html`<option value="${name}" ?selected=${name === firstItem}>${search.isCurrency(name) ? currencyDisplayName(name) : name}</option>`)}
            </select>
            <button type="submit" class="dialog-button dialog-button--primary chains-find">Find</button>
        </form>
        <p class="chains-intro">Trade at each shop in order. ×3 means you end with 3 times the value you started with.</p>
        <div class="chains-status" role="status"></div>
        <div class="chains-results"></div>`);

    const form = panel.querySelector<HTMLFormElement>('.chains-form');
    const status = panel.querySelector<HTMLElement>('.chains-status');
    const results = panel.querySelector<HTMLElement>('.chains-results');
    if (!form || !status || !results) { return; }
    const state: PanelState = { deps, search, status, results, run: 0, chains: [] };
    form.addEventListener('submit', (event) => {
        event.preventDefault();
        const start = readStart(form);
        if (start) { void runSearch(state, start); }
    });
    void runSearch(state, { name: firstItem, amount: DEFAULT_START.amount });
}
