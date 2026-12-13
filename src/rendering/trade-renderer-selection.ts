/**
 * Row selection in the trade table (see trade-renderer.ts): Ctrl/Cmd+click,
 * Shift ranges and select all, kept on the rows in view and on the results
 * as they change.
 *
 * @module rendering/trade-renderer-selection
 */

import { CSS_CLASSES } from '../constants/selectors.js';
import type { FilterResult } from '../search/trade-filter.js';
import { getTradeKey } from '../trade-key.js';
import { TradeSelection } from './trade-selection.js';

/** The selected rows of the results */
export interface ResultsSelection {
    /** Whether a trade is selected */
    readonly has: (tradeKey: string) => boolean;
    /** The selected results, in display order */
    readonly getSelected: () => FilterResult[];
    /** New results are shown: only the selected trades still among them stay selected */
    readonly setResults: (results: readonly FilterResult[]) => void;
    /** See TradeRendererHandler.selectRow */
    readonly selectRow: (row: HTMLElement, mode: 'toggle' | 'range', from?: HTMLElement) => void;
    readonly selectAll: () => void;
    /** Deselect everything; returns whether anything was selected */
    readonly clearSelection: () => boolean;
}

/**
 * Show whether a trade row is selected
 * @param row - Trade row element
 * @param selected - Whether the row is part of the selection
 */
export function setRowSelected(row: HTMLElement, selected: boolean): void {
    row.classList.toggle('selected', selected);
    row.setAttribute('aria-selected', String(selected));
}

/**
 * Create the selection of the results
 * @returns The selection, of no results until they are set
 */
export function createResultsSelection(): ResultsSelection {
    const selection = new TradeSelection();
    let results: readonly FilterResult[] = [];
    let keyedResults: readonly { key: string; result: FilterResult }[] | undefined;

    /**
     * Results with their trade keys, computed on first use after each render
     * @returns Every result in display order
     */
    function getKeyedResults(): readonly { key: string; result: FilterResult }[] {
        keyedResults ??= results.map(result => ({ key: getTradeKey(result.trade), result }));
        return keyedResults;
    }

    function syncSelection(): void {
        for (const row of document.querySelectorAll<HTMLElement>(`#results .${CSS_CLASSES.TRADE_ROW}`)) {
            setRowSelected(row, selection.has(row.dataset['tradeKey'] ?? ''));
        }
    }

    return {
        has: tradeKey => selection.has(tradeKey),
        getSelected: () => getKeyedResults().filter(({ key }) => selection.has(key)).map(({ result }) => result),
        setResults: (next) => {
            results = next;
            keyedResults = undefined;
            // Rows that dropped out of the results can't be copied from view
            if (selection.size > 0) { selection.retain(new Set(getKeyedResults().map(entry => entry.key))); }
        },
        selectRow: (row, mode, from) => {
            const key = row.dataset['tradeKey'];
            if (!key) { return; }
            if (mode === 'toggle') {
                selection.toggle(key);
            } else {
                selection.selectRange(getKeyedResults().map(entry => entry.key), key, from?.dataset['tradeKey']);
            }
            syncSelection();
        },
        selectAll: () => {
            selection.selectAll(getKeyedResults().map(entry => entry.key));
            syncSelection();
        },
        clearSelection: () => {
            const hadSelection = selection.size > 0;
            selection.clear();
            if (hadSelection) { syncSelection(); }
            return hadSelection;
        },
    };
}
