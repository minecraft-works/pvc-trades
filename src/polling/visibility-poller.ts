/**
 * Visibility-aware polling: runs a task every `intervalMs` while the page is
 * visible, pauses while it is hidden, and runs once right away when it
 * becomes visible again. Runs never overlap: the next one is scheduled only
 * after the previous one has finished, so a slow run cannot pile up.
 *
 * @module polling/visibility-poller
 */

/** The parts of `Document` the poller uses (injectable for tests) */
export type VisibilityDocument = Pick<Document, 'hidden' | 'addEventListener' | 'removeEventListener'>;

/** Options for {@link createVisibilityPoller} */
export interface VisibilityPollerOptions {
    /** Time between the end of one run and the start of the next */
    readonly intervalMs: number;
    /** The task; errors are caught so polling continues */
    readonly run: () => unknown;
    /** Document whose visibility pauses and resumes polling */
    readonly document: VisibilityDocument;
}

/** A poller created by {@link createVisibilityPoller} */
export interface VisibilityPoller {
    /** Start polling; the first run is one interval from now (or on {@link pollNow}) */
    readonly start: () => void;
    /** Stop polling; a run in progress finishes but schedules nothing */
    readonly stop: () => void;
    /** Run now (or join the run in progress), then continue on the interval */
    readonly pollNow: () => Promise<void>;
}

/**
 * Create a poller that pauses while the page is hidden and never runs concurrently.
 * @param options - Interval, task and document
 * @returns Poller with start, stop and pollNow
 */
export function createVisibilityPoller(options: VisibilityPollerOptions): VisibilityPoller {
    const { intervalMs, run, document } = options;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inFlight: Promise<void> | undefined;

    function clearTimer(): void {
        clearTimeout(timer);
        timer = undefined;
    }

    function schedule(): void {
        clearTimer();
        if (running && !document.hidden && !inFlight) {
            timer = setTimeout(() => { void pollNow(); }, intervalMs);
        }
    }

    async function runOnce(): Promise<void> {
        try {
            await run();
        } catch {
            // The task reports its own errors; polling carries on
        }
    }

    function pollNow(): Promise<void> {
        if (inFlight) { return inFlight; }
        clearTimer();
        inFlight = runOnce().finally(() => {
            inFlight = undefined;
            schedule();
        });
        return inFlight;
    }

    function onVisibilityChange(): void {
        if (document.hidden) {
            clearTimer();
        } else if (running) {
            void pollNow();
        }
    }

    return {
        start: () => {
            if (running) { return; }
            running = true;
            document.addEventListener('visibilitychange', onVisibilityChange);
            schedule();
        },
        stop: () => {
            running = false;
            clearTimer();
            document.removeEventListener('visibilitychange', onVisibilityChange);
        },
        pollNow,
    };
}
