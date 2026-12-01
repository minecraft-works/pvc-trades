/**
 * Lazy entry of the history Worker's live updates (ADR-021): the trend arrows
 * (ADR-029) and the new trades (ADR-034) load as one chunk after the first
 * data load, through app/history-updates.ts.
 *
 * @module app/history-lazy
 */

export { startNewTradeUpdates } from '../history/new-trades-client.js';
export { startTrendUpdates } from '../history/trends-client.js';
