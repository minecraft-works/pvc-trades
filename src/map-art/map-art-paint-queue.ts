/**
 * Cancellable, concurrency-limited paint queue for the Map Art gallery: keeps
 * only a few picture loads in flight at once, yields a turn between completed
 * tasks so clicks and tab switches are never starved, and cancels queued and
 * in-flight work immediately when the view hides or redraws. Pure.
 *
 * @module map-art/map-art-paint-queue
 */

/** A queued paint job */
interface PaintJob {
    /** Runs the paint, stopping early when `signal` aborts */
    readonly run: (signal: AbortSignal) => Promise<void>;
    /** Called when the job is dropped before it finishes (still queued, or aborted while running) */
    readonly onCancel?: (() => void) | undefined;
}

/** Options for {@link createPaintQueue} */
export interface PaintQueueOptions {
    /** Maximum jobs running at the same time */
    readonly concurrency?: number | undefined;
    /** Yields to the event loop before starting the next queued job after one finishes */
    readonly yieldTurn?: (() => Promise<void>) | undefined;
}

/** A cancellable, concurrency-limited queue of async jobs */
export interface PaintQueue {
    /** Queue a job; starts right away if a slot is free */
    readonly enqueue: (run: (signal: AbortSignal) => Promise<void>, onCancel?: () => void) => void;
    /** Drop every queued job and abort all in-flight ones */
    readonly cancel: () => void;
}

/** Default concurrent picture paints: enough to saturate HTTP/2 without starving UI or other views */
const DEFAULT_CONCURRENCY = 6;

/**
 * Yield one macrotask turn so user input (clicks, tab switches, scroll) runs before the next paint starts
 * @returns Resolves on the next timer turn
 */
function nextTurn(): Promise<void> {
    return new Promise((resolve) => { globalThis.setTimeout(resolve, 0); });
}

/**
 * Create a cancellable, concurrency-limited paint queue
 * @param options - Concurrency limit and turn yielder
 * @returns The queue
 */
export function createPaintQueue(options: PaintQueueOptions = {}): PaintQueue {
    const concurrency = Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY);
    const yieldTurn = options.yieldTurn ?? nextTurn;
    let controller = new AbortController();
    let pending: PaintJob[] = [];
    let active = 0;

    const runJob = async (job: PaintJob, signal: AbortSignal): Promise<void> => {
        try {
            await job.run(signal);
        } catch {
            // Individual paint failures are handled by the caller
        } finally {
            active--;
            if (signal.aborted) { job.onCancel?.(); }
            if (pending.length > 0) { void yieldTurn().then(() => { drain(); }); }
        }
    };

    const drain = (): void => {
        while (active < concurrency && pending.length > 0) {
            const job = pending.shift();
            if (!job) { break; }
            active++;
            void runJob(job, controller.signal);
        }
    };

    return {
        enqueue: (run, onCancel) => {
            pending.push({ run, onCancel });
            drain();
        },
        cancel: () => {
            const dropped = pending;
            pending = [];
            controller.abort();
            controller = new AbortController();
            for (const job of dropped) { job.onCancel?.(); }
        },
    };
}
