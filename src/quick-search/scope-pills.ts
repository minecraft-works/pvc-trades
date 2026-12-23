/**
 * Pill row under the search fields: one pill per active lens, biome,
 * excluded lens ("not Map Art"), shop filter, Nearby filter and trade filter, in WHAT → WHO → HOW order. Clicking a pill opens the menu to
 * change it; its ✕ removes it. The row is hidden while nothing narrows the
 * results. Its code loads at the first scope that narrows the results (ADR-021).
 * Which pills a scope has, and what they do, is scope-pill-specs.ts.
 *
 * @module quick-search/scope-pills
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { renderTemplate } from '../rendering/render.js';
import { isScopeActive, type SearchSide } from '../search/scope.js';
import { collectPills, type PillSpec, type ScopePillActions } from './scope-pill-specs.js';

/** Dependencies from the host module */
export interface ScopePillsDeps extends ScopePillActions {
    /** Focus a search field, e.g. after its last pill was removed */
    focusField: (side: SearchSide) => void;
}

/** Public API */
export interface ScopePills {
    /** Redraw the row from the current scope */
    render: () => void;
}

function pillTemplate(pill: PillSpec, onRemove: () => void): TemplateResult {
    return html`<span class="scope-pill scope-pill--${pill.tone}" data-pill=${pill.id} role="listitem">
        <button type="button" class="scope-pill-body" title=${pill.title ?? 'Change'} aria-label=${`${pill.description}. Change`} @click=${pill.edit}>
            ${pill.prefix ? html`<span class="scope-pill-prefix">${pill.prefix}</span> ` : nothing}<span class="scope-pill-label">${pill.label}</span>
        </button>
        <button type="button" class="scope-pill-clear touch-reach" title="Remove" aria-label=${`Remove ${pill.description}`} @click=${onRemove}>✕</button>
    </span>`;
}

/**
 * Render the pill row into its container and keep it in sync on {@link ScopePills.render}.
 * @param container - Element that receives the pills
 * @param deps - Host callbacks
 * @returns Pill row handler
 */
export function createScopePills(container: HTMLElement, deps: ScopePillsDeps): ScopePills {
    /**
     * Remove a pill and keep keyboard focus in the row: on the next pill's ✕,
     * or on the pill's search field when none are left
     * @param pill - Pill to remove
     */
    function removePill(pill: PillSpec): void {
        const ids = [...container.querySelectorAll<HTMLElement>('[data-pill]')].map(element => element.dataset['pill']);
        const index = ids.indexOf(pill.id);
        pill.remove();
        const clears = [...container.querySelectorAll<HTMLElement>('.scope-pill-clear')];
        const next = clears[Math.min(index, clears.length - 1)];
        if (next) {
            next.focus();
        } else {
            deps.focusField(pill.side);
        }
    }

    function renderPills(): void {
        const scope = deps.getScope();
        container.classList.toggle('hidden', !isScopeActive(scope));
        renderTemplate(html`${collectPills(scope, deps).map(pill => pillTemplate(pill, () => { removePill(pill); }))}`, container);
    }

    renderPills();
    return { render: renderPills };
}
