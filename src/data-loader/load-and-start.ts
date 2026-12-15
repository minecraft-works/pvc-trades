/**
 * Code loaded on demand that must be started once, with what is known only
 * later (the shop data refreshes start from the initial load, ADR-021). A
 * failed load is tried again at the next call; the start waits for the first
 * load that succeeds, whichever call brings it.
 *
 * @module data-loader/load-and-start
 */

/**
 * Wrap a load and a start
 * @param load - Loads the code, once (again after a failure)
 * @param start - Starts what was loaded, once, with the first arguments given
 * @returns Loads (and starts, once arguments were given): the loaded value, or a rejection when the load failed
 *
 * @example
 * const loadRefresh = loadAndStart(() => import('./refresh-loader.js'), (module, initial) => module.begin(initial));
 * await loadRefresh();          // loads, does not start
 * await loadRefresh(initial);   // starts with initial
 */
export function loadAndStart<T, A>(load: () => Promise<T>, start: (value: T, arguments_: A) => void): (arguments_?: A) => Promise<T> {
    let loading: Promise<T> | undefined;
    let startWith: A | undefined;
    let started = false;
    return async (arguments_) => {
        startWith ??= arguments_;
        loading ??= load().catch((error: unknown) => {
            loading = undefined;
            throw error;
        });
        const value = await loading;
        if (!started && startWith !== undefined) {
            started = true;
            start(value, startWith);
        }
        return value;
    };
}
