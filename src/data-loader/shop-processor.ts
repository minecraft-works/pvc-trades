/**
 * Runs the shop data pipeline (shop-pipeline.ts) in a module worker
 * (ADR-032). When the browser can't start the worker, or it fails, the
 * pipeline runs on the main thread instead, loaded on demand.
 *
 * @module data-loader/shop-processor
 */

import { SHOP_WORKER } from '../constants/thresholds.js';
import { getValuationSettings } from '../stores/valuation-settings.js';
import type { MarketPriceMap } from '../valuation/market-price.js';
import type { MappingRule } from './mapping-rules.js';
import workerUrl from './shop-data.worker.ts?worker&url';
import { createResultCollector, isSameSettings, type PipelineResult, type PipelineSettings, type ShopWorkerRequest, type ShopWorkerResponse, type ShopWorkerResult } from './shop-worker-protocol.js';

/**
 * Process a shop data body: see `processShopPayload()` in shop-pipeline.ts
 * @param payload - Body of the shop data response
 * @param rules - Mapping rules
 * @param signal - Aborting it rejects with its reason (a refresh that took too long or
 *   was stopped). The worker has a time limit of its own (`SHOP_WORKER.PROCESS_TIMEOUT_MS`):
 *   past that it counts as failed and the body is processed on the main thread
 * @returns Processed data, or `invalid`; rejects when the payload is not JSON
 */
export type ShopProcessor = (
    payload: string,
    rules: readonly MappingRule[],
    signal?: Readonly<AbortSignal>,
    historyPrices?: MarketPriceMap
) => Promise<PipelineResult>;

/** The part of the Trusted Types API used here (not in TypeScript's DOM typings) */
interface TrustedTypesApi {
    createPolicy: (name: string, rules: { createScriptURL: (value: string) => string }) => { createScriptURL: (value: string) => string };
}

/** The worker could not start, stopped working or didn't answer in time; the request runs on the main thread */
class WorkerFailure extends Error {}

/**
 * The worker URL as the page's CSP (`require-trusted-types-for`) accepts it:
 * through the `shop-data-worker` policy, which passes only this URL
 * @param url - Worker script URL
 * @returns Trusted script URL, or the plain URL in browsers without Trusted Types
 */
function trustedWorkerUrl(url: string): string {
    const { trustedTypes } = globalThis as { trustedTypes?: TrustedTypesApi };
    const policy = trustedTypes?.createPolicy('shop-data-worker', {
        createScriptURL: (value) => {
            if (value !== url) { throw new TypeError(`Not the shop data worker: ${value}`); }
            return value;
        },
    });
    return policy ? policy.createScriptURL(url) : url;
}

/** A request waiting for the worker's answer */
interface Pending {
    /** Joins the parts of the answer, see {@link createResultCollector} */
    readonly collect: (message: ShopWorkerResult) => PipelineResult | undefined;
    readonly resolve: (result: PipelineResult) => void;
    readonly reject: (error: Readonly<Error>) => void;
}

/**
 * Hand a worker's message to the request it answers
 * @param pending - Requests waiting for the worker, by id
 * @param response - The message
 */
function answer(pending: Map<number, Pending>, response: ShopWorkerResponse): void {
    const request = pending.get(response.id);
    if (!request) { return; }
    if (response.kind === 'error') {
        pending.delete(response.id);
        request.reject(new Error(response.error));
        return;
    }
    const result = request.collect(response);
    if (result) {
        pending.delete(response.id);
        request.resolve(result);
    }
}

/**
 * Wait for the worker's answer to one request
 * @param pending - Requests waiting for the worker, by id; the request is added
 * @param id - The request's id
 * @param signal - The caller's: aborting it rejects with its reason
 * @param fail - Gives up on the worker, rejecting every request
 * @param send - Posts the request to the worker
 * @returns The processed data
 */
function awaitAnswer(pending: Map<number, Pending>, id: number, signal: Readonly<AbortSignal> | undefined, fail: () => void, send: () => void): Promise<PipelineResult> {
    return new Promise((resolve, reject) => {
        const onAbort = (): void => {
            settle();
            pending.delete(id);
            reject(signal?.reason instanceof Error ? signal.reason : new Error('Shop data processing aborted'));
        };
        // A worker that stays silent (its script never loads) must not hold the load or the refreshes forever.
        // Only this limit counts against the worker: the caller's signal may time out on a slow download.
        const timer = setTimeout(fail, SHOP_WORKER.PROCESS_TIMEOUT_MS);
        function settle(): void {
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
        }
        pending.set(id, {
            collect: createResultCollector(),
            resolve: (result) => { settle(); resolve(result); },
            reject: (error) => { settle(); reject(error); },
        });
        if (signal?.aborted) { onAbort(); return; }
        signal?.addEventListener('abort', onAbort, { once: true });
        send();
    });
}

/**
 * Create the shop data processor. The worker starts at once, so its script
 * loads while the shop data downloads, and stays for the refreshes.
 * @returns Function that processes a shop data body off the main thread when it can
 */
export function createShopProcessor(): ShopProcessor {
    let worker: Readonly<Worker> | undefined;
    // What the running worker was last sent: a new worker has none, so it gets them again
    let sentSettings: PipelineSettings | undefined;
    let workerFailed = typeof Worker === 'undefined';
    let nextId = 0;
    const pending = new Map<number, Pending>();

    function fail(): void {
        workerFailed = true;
        worker?.terminate();
        worker = undefined;
        sentSettings = undefined;
        for (const request of pending.values()) { request.reject(new WorkerFailure('Shop data worker failed')); }
        pending.clear();
    }

    function startWorker(): Readonly<Worker> {
        try {
            const started = new Worker(trustedWorkerUrl(workerUrl), { type: 'module', name: 'shop-data' });
            sentSettings = undefined;
            started.addEventListener('message', (event: Readonly<MessageEvent<ShopWorkerResponse>>) => { answer(pending, event.data); });
            // Fires when the script can't load (blocked, offline without it) or a message can't be read
            started.addEventListener('error', fail);
            started.addEventListener('messageerror', fail);
            return started;
        } catch {
            workerFailed = true;
            throw new WorkerFailure('Shop data worker could not start');
        }
    }

    function inWorker(
        payload: string,
        settings: PipelineSettings,
        signal: Readonly<AbortSignal> | undefined,
        historyPrices: MarketPriceMap | undefined
    ): Promise<PipelineResult> {
        const running = worker ?? startWorker();
        worker = running;
        const id = nextId++;
        return awaitAnswer(pending, id, signal, fail, () => {
            // Messages arrive in the order they were sent: the worker has the settings before it processes
            if (!sentSettings || !isSameSettings(sentSettings, settings)) {
                running.postMessage({ kind: 'settings', settings } satisfies ShopWorkerRequest);
                sentSettings = settings;
            }
            running.postMessage({ kind: 'process', id, payload, historyPrices } satisfies ShopWorkerRequest);
        });
    }

    // Start now, so the worker script loads while the shop data downloads
    if (!workerFailed) {
        try {
            worker = startWorker();
        } catch {
            // Requests run on the main thread
        }
    }

    return async (payload, rules, signal, historyPrices) => {
        const settings: PipelineSettings = { ...getValuationSettings(), rules };
        if (!workerFailed) {
            try {
                return await inWorker(payload, settings, signal, historyPrices);
            } catch (error) {
                if (!(error instanceof WorkerFailure)) { throw error; }
                console.warn('Shop data worker unavailable, processing on the main thread');
            }
        }
        const { processShopPayload } = await import('./shop-pipeline.js');
        return processShopPayload(payload, settings, historyPrices);
    };
}