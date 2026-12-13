/**
 * Shop data worker (ADR-032): runs the shop data pipeline off the main
 * thread, so parsing, validating, processing and pricing ~7k trades never
 * blocks scrolling or typing. Loaded by shop-processor.ts as a module worker.
 *
 * @module data-loader/shop-data.worker
 */

import { SHOP_WORKER } from '../constants/thresholds.js';
import { setBlockConversionTable } from '../valuation/block-conversion-table.js';
import { processShopPayload } from './shop-pipeline.js';
import { type PipelineSettings, type ShopWorkerRequest, type ShopWorkerResponse, toWorkerMessages } from './shop-worker-protocol.js';

/** The parts of the dedicated worker scope used here (the project is typed with the DOM's globals) */
declare const self: {
    addEventListener: (type: 'message', listener: (event: Readonly<MessageEvent<ShopWorkerRequest>>) => void) => void;
    postMessage: (message: ShopWorkerResponse) => void;
};

/** The settings of the latest `settings` message: the page sends them once, and again when they change */
let settings: PipelineSettings | undefined;

/**
 * Keep the page's settings for the requests that follow, and give this thread's item identity
 * helpers the same block conversions
 * @param received - Settings sent by the page
 */
function applySettings(received: PipelineSettings): void {
    setBlockConversionTable(received.blockConversions);
    settings = received;
}

self.addEventListener('message', (event) => {
    const request = event.data;
    if (request.kind === 'settings') {
        applySettings(request.settings);
        return;
    }
    const { id, payload } = request;
    let messages: Iterable<ShopWorkerResponse>;
    try {
        if (!settings) { throw new Error('Shop data worker has no settings'); }
        messages = toWorkerMessages(id, processShopPayload(payload, settings), SHOP_WORKER.TRADES_PER_MESSAGE);
    } catch (error) {
        messages = [{ id, kind: 'error', error: String(error) }];
    }
    // Each message is made as it is posted, so the parts of the result never pile up next to the result
    for (const message of messages) { self.postMessage(message); }
});
