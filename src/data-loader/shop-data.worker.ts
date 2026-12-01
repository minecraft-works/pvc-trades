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

/**
 * Give this thread's stores the page's config, core blocks and block conversions
 * @param settings - Settings sent with the request
 */
function applySettings(settings: PipelineSettings): void {
    configStore.set(settings.config);
    coreBlocksStore.set([...settings.coreBlocks]);
    blockConversionsStore.set(settings.blockConversions);
}

self.addEventListener('message', (event) => {
    const { id, payload, settings } = event.data;
    let messages: readonly ShopWorkerResponse[];
    try {
        applySettings(settings);
        messages = toWorkerMessages(id, processShopPayload(payload, settings.rules), SHOP_WORKER.TRADES_PER_MESSAGE);
    } catch (error) {
        messages = [{ id, kind: 'error', error: String(error) }];
    }
    for (const message of messages) { self.postMessage(message); }
});
