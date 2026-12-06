/**
 * Shop data worker (ADR-032): runs the shop data pipeline off the main
 * thread, so parsing, validating, processing and pricing ~7k trades never
 * blocks scrolling or typing. Loaded by shop-processor.ts as a module worker.
 *
 * @module data-loader/shop-data.worker
 */

import { SHOP_WORKER } from '../constants.js';
import { blockConversionsStore } from '../stores/block-conversions-store.js';
import { configStore } from '../stores/config-store.js';
import { coreBlocksStore } from '../stores/core-blocks-store.js';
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
 * Give this thread's stores the page's config, core blocks and block conversions
 * @param received - Settings sent by the page
 */
function applySettings(received: PipelineSettings): void {
    configStore.set(received.config);
    coreBlocksStore.set([...received.coreBlocks]);
    blockConversionsStore.set(received.blockConversions);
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
        messages = toWorkerMessages(id, processShopPayload(payload, settings.rules), SHOP_WORKER.TRADES_PER_MESSAGE);
    } catch (error) {
        messages = [{ id, kind: 'error', error: String(error) }];
    }
    // Each message is made as it is posted, so the parts of the result never pile up next to the result
    for (const message of messages) { self.postMessage(message); }
});
