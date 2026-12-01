/**
 * Polling that pauses while the page is hidden.
 *
 * A poller calls `run` every `intervalMs` while started and the page is
 * visible. When the page is hidden the schedule stops, or slows down to
 * `hiddenIntervalMs` if that is set; when it is shown again the poller polls
 * at once and resumes. Polls never overlap: a tick
 * while a poll is still running is skipped, and {@link VisibilityPoller.pollNow}
 * then returns the running poll. Each poll gets an `AbortSignal` that aborts
 * when the poller stops (its result is stale then) or after `timeoutMs`.
 *
 * @module polling/visibility-poller
 */

/** The bits of `document` the poller needs (a fake in tests) */
export interface VisibilitySource {
    readonly visibilityState: DocumentVisibilityState;
    addEventListener: (type: 'visibilitychange', listener: () => void) => void;
    removeEventListener: (type: 'visibilitychange', listener: () => void) => void;
}

/** Options for {@link createVisibilityPoller} */
export interface VisibilityPollerOptions {
    /** Time between polls while visible */
    readonly intervalMs: number;
    /** One poll; should stop its work when `signal` aborts */
    readonly run: (signal: Readonly<AbortSignal>) => Promise<void> | void;
    /** Document whose visibility pauses polling (default: the page's `document`) */
    readonly document?: VisibilitySource;
    /** Abort a poll that takes longer than this (default: never) */
    readonly timeoutMs?: number;
    /** Time between polls while hidden (default: undefined, no polls while hidden) */
    readonly hiddenIntervalMs?: number | undefined;
}

/** Public API */
export interface VisibilityPoller {
    /** Poll every `intervalMs` while the page is visible. Does not poll at once: call `pollNow` for that. */
    start: () => void;
    /** Stop polling and abort a running poll */
    stop: () => void;
    /** Poll now, or return the poll that is running; works whether started or not */
    pollNow: () => Promise<void>;
    /** Change the interval while hidden; `undefined` pauses polling while hidden. Applies at once. */
    setHiddenIntervalMs: (ms: number | undefined) => void;
}

interface RunningPoll {
    readonly controller: AbortController;
    readonly done: Promise<void>;
}

/**
 * Create a poller that pauses while the page is hidden.
 * @param options - Interval, poll function, document and timeout
 * @returns Poller, not started yet
 */
export function createVisibilityPoller(options: VisibilityPollerOptions): VisibilityPoller {
    const { intervalMs, run, timeoutMs } = options;
    const source = options.document ?? document;
    let hiddenIntervalMs = options.hiddenIntervalMs;
    let started = false;
    let timer: ReturnType<typeof setInterval> | undefined;
    let running: RunningPoll | undefined;

    async function execute(controller: AbortController): Promise<void> {
        const timeout = timeoutMs === undefined
            ? undefined
            : setTimeout(() => { controller.abort(new DOMException('Poll timed out', 'TimeoutError')); }, timeoutMs);
        try {
            await run(controller.signal);
        } catch {
            // `run` reports its own failures; a failed or aborted poll just waits for the next one
        } finally {
            clearTimeout(timeout);
            if (isRunning(controller)) { running = undefined; }
        }
    }

    function pollNow(): Promise<void> {
        if (running) { return running.done; }
        const controller = new AbortController();
        const placeholder: RunningPoll = { controller, done: Promise.resolve() };
        running = placeholder;
        const done = execute(controller);
        // Unless `run` already finished (it threw synchronously), this poll is the running one
        if (isRunning(controller)) { running = { controller, done }; }
        return done;
    }

    function isRunning(controller: AbortController): boolean {
        return running?.controller === controller;
    }

    function unschedule(): void {
        clearInterval(timer);
        timer = undefined;
    }

    /** Poll at the interval for the current visibility, or not at all while hidden without one */
    function schedule(): void {
        unschedule();
        const interval = source.visibilityState === 'hidden' ? hiddenIntervalMs : intervalMs;
        if (interval !== undefined) {
            timer = setInterval(() => { void pollNow(); }, interval);
        }
    }

    function onVisibilityChange(): void {
        if (source.visibilityState !== 'hidden') { void pollNow(); }
        schedule();
    }

    return {
        start() {
            if (started) { return; }
            started = true;
            source.addEventListener('visibilitychange', onVisibilityChange);
            schedule();
        },
        stop() {
            started = false;
            source.removeEventListener('visibilitychange', onVisibilityChange);
            unschedule();
            running?.controller.abort(new DOMException('Poller stopped', 'AbortError'));
            running = undefined;
        },
        setHiddenIntervalMs(ms) {
            hiddenIntervalMs = ms;
            if (started && source.visibilityState === 'hidden') { schedule(); }
        },
        pollNow,
    };
}
