/**
 * Chain scan worker (ADR-047): searches its share of the chain starts off
 * the main thread, so a wide search of a minute or more never holds up the
 * page. Started by app/chains-data.ts, a few at once.
 *
 * @module app/chain-scan.worker
 */

import { blockConversionsStore } from '../stores/block-conversions-store.js';
import { configStore } from '../stores/config-store.js';
import { coreBlocksStore } from '../stores/core-blocks-store.js';
import type { Trade } from '../types.js';
import { createChainLookups } from '../valuation/chain-lookups.js';
import { scanChains, toWireChains } from '../valuation/chain-scan.js';
import { restoreValuation } from '../valuation/valuation-model.js';
import type { ChainScanProgress, ChainScanRequest } from './chain-scan-protocol.js';

/** The parts of the dedicated worker scope used here (the project is typed with the DOM's globals) */
declare const self: {
    addEventListener: (type: 'message', listener: (event: Readonly<MessageEvent<ChainScanRequest>>) => void) => void;
    postMessage: (message: ChainScanProgress) => void;
};

/** Least time between progress messages that bring no new chains */
const PROGRESS_MS = 200;

self.addEventListener('message', (event) => {
    const { settings, trades, tables, starts, diamondValue, beamWidth } = event.data;
    configStore.set(settings.config);
    coreBlocksStore.set([...settings.coreBlocks]);
    blockConversionsStore.set(settings.blockConversions);
    const { getValue, getCashValue } = createChainLookups(restoreValuation(tables));
    const indexes = new Map<Trade, number>(trades.map((trade, index) => [trade, index]));
    let posted: unknown;
    let postedAt = 0;
    for (const step of scanChains(trades, { starts, diamondValue, beamWidth, getValue, getCashValue, currencies: [] })) {
        const changed = step.chains !== posted;
        if (!changed && !step.done && performance.now() - postedAt < PROGRESS_MS) { continue; }
        self.postMessage({ searched: step.searched, done: step.done, chains: changed ? toWireChains(step.chains, indexes) : undefined });
        posted = step.chains;
        postedAt = performance.now();
    }
});
