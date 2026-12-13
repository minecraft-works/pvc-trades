/**
 * Unit tests for src/data-loader/shop-processor.ts, with a fake Worker
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { SHOP_WORKER } from '../constants/thresholds.js';
import type { MappingRule } from './mapping-rules.js';
import { createShopProcessor } from './shop-processor.js';
import { type ShopWorkerRequest, toWorkerMessages } from './shop-worker-protocol.js';

vi.mock('./shop-data.worker.ts?worker&url', () => ({ default: '/shop-data.worker.js' }));

const PAYLOAD = JSON.stringify({ data: [] });
const WORKER_ANSWER_TIMEOUT_MS = 1000;

/** Whether the fake workers answer requests */
const fakeWorkers = { answers: false };

/** A worker that records requests and answers only when `fakeWorkers.answers` is set */
class FakeWorker {
    static readonly started: FakeWorker[] = [];
    readonly requests: ShopWorkerRequest[] = [];
    /** The rules of each settings message */
    readonly settingsRules: (readonly MappingRule[])[] = [];
    /**
     * The requests to process a payload, without the settings messages
     * @returns Requests, oldest first
     */
    get processRequests(): ShopWorkerRequest[] { return this.requests.filter(request => request.kind === 'process'); }
    terminated = false;
    private readonly listeners: ((event: { data: unknown }) => void)[] = [];

    constructor() { FakeWorker.started.push(this); }

    addEventListener(type: string, listener: (event: { data: unknown }) => void): void {
        if (type === 'message') { this.listeners.push(listener); }
    }

    postMessage(request: ShopWorkerRequest): void {
        this.requests.push(request);
        if (request.kind === 'settings') {
            this.settingsRules.push(request.settings.rules);
            return;
        }
        if (!fakeWorkers.answers) { return; }
        const result = { kind: 'processed', data: { trades: [], keys: [], deviations: [], prices: { pairPrices: new Map(), itemValues: new Map(), marketReferences: new Map(), tightRates: new Map(), yardsticks: new Map() } } } as const;
        for (const message of toWorkerMessages(request.id, result, 1000)) {
            queueMicrotask(() => { for (const listener of this.listeners) { listener({ data: message }); } });
        }
    }

    terminate(): void { this.terminated = true; }
}

/**
 * An abort signal that times out like `AbortSignal.timeout()`, on the (fake) timers
 * @param ms - Timeout
 * @returns Signal
 */
function timeoutSignal(ms: number): AbortSignal {
    const controller = new AbortController();
    setTimeout(() => { controller.abort(new DOMException('Timed out', 'TimeoutError')); }, ms);
    return controller.signal;
}

beforeEach(() => {
    FakeWorker.started.length = 0;
    fakeWorkers.answers = false;
    vi.useFakeTimers();
    vi.stubGlobal('Worker', FakeWorker);
    vi.spyOn(console, 'warn').mockImplementation(() => { /* expected */ });
});

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('shop data processor', () => {
    test('uses the worker while it answers', async () => {
        fakeWorkers.answers = true;
        const process = createShopProcessor();

        await expect(process(PAYLOAD, [], timeoutSignal(WORKER_ANSWER_TIMEOUT_MS))).resolves.toMatchObject({ kind: 'processed' });
        expect(FakeWorker.started).toHaveLength(1);
        expect(FakeWorker.started[0]?.processRequests).toHaveLength(1);
        expect(FakeWorker.started[0]?.terminated).toBe(false);
    });

    test('sends the settings once, and again only when they change', async () => {
        fakeWorkers.answers = true;
        const process = createShopProcessor();
        const rules: MappingRule[] = [];

        await process(PAYLOAD, rules);
        await process(PAYLOAD, rules);
        await process(PAYLOAD, []);

        expect(FakeWorker.started[0]?.requests.map(request => request.kind)).toEqual(['settings', 'process', 'process', 'settings', 'process']);
        const [first, second] = FakeWorker.started[0]?.settingsRules ?? [];
        expect(first).toBe(rules);
        expect(second).not.toBe(rules);
    });

    test('processes on the main thread when the worker stays silent for its own time limit', async () => {
        const process = createShopProcessor();
        const result = process(PAYLOAD, []);
        await vi.advanceTimersByTimeAsync(SHOP_WORKER.PROCESS_TIMEOUT_MS);

        await expect(result).resolves.toMatchObject({ kind: 'processed', data: { trades: [] } });
        const worker = FakeWorker.started[0];
        expect(worker?.terminated).toBe(true);

        // Later requests skip the worker
        await expect(process(PAYLOAD, [], timeoutSignal(WORKER_ANSWER_TIMEOUT_MS))).resolves.toMatchObject({ kind: 'processed' });
        expect(worker?.processRequests).toHaveLength(1);
    });

    test("a timeout of the caller's signal (a slow refresh) rejects, and keeps the worker", async () => {
        const process = createShopProcessor();
        const result = process(PAYLOAD, [], timeoutSignal(WORKER_ANSWER_TIMEOUT_MS));
        const rejected = expect(result).rejects.toMatchObject({ name: 'TimeoutError' });
        await vi.advanceTimersByTimeAsync(WORKER_ANSWER_TIMEOUT_MS);

        await rejected;
        expect(FakeWorker.started[0]?.terminated).toBe(false);

        fakeWorkers.answers = true;
        await expect(process(PAYLOAD, [], timeoutSignal(WORKER_ANSWER_TIMEOUT_MS))).resolves.toMatchObject({ kind: 'processed' });
        expect(FakeWorker.started[0]?.processRequests).toHaveLength(2);
    });

    test('gives up a request whose signal aborts for another reason, and keeps the worker', async () => {
        const process = createShopProcessor();
        const controller = new AbortController();
        const result = process(PAYLOAD, [], controller.signal);
        const stopped = new DOMException('Poller stopped', 'AbortError');
        controller.abort(stopped);

        await expect(result).rejects.toBe(stopped);
        expect(FakeWorker.started[0]?.terminated).toBe(false);

        fakeWorkers.answers = true;
        await expect(process(PAYLOAD, [], timeoutSignal(WORKER_ANSWER_TIMEOUT_MS))).resolves.toMatchObject({ kind: 'processed' });
        expect(FakeWorker.started[0]?.processRequests).toHaveLength(2);
    });
});
