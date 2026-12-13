/**
 * The valuation of the current shop data on the page, restored from the
 * price tables the shop data worker posts (ADR-032) once per data load and
 * shared by the lazy dialogs that need exchange rates (the exchange rates
 * dialog, the bulk buy planner). Only lazy code imports this module, so the
 * currency graph stays out of the initial bundle (ADR-021).
 *
 * @module app/restored-valuation
 */

import { getValuationSettings } from '../stores/valuation-settings.js';
import { type PriceTables, restoreValuation, type Valuation } from '../valuation/valuation-model.js';

/** The last restored valuation and the price tables it came from */
let restored: { readonly tables: PriceTables; readonly valuation: Valuation } | undefined;

/**
 * The valuation of some price tables, restored once per set of tables
 * @param tables - The data loader's current price tables, if any
 * @returns The valuation, or undefined before the first load
 */
export function getRestoredValuation(tables: PriceTables | undefined): Valuation | undefined {
    if (!tables) { return undefined; }
    if (restored?.tables !== tables) { restored = { tables, valuation: restoreValuation(tables, getValuationSettings()) }; }
    return restored.valuation;
}
