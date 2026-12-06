/**
 * On-demand code loading (ADR-021).
 *
 * @module app/load-once
 */

/**
 * Wrap a loader (usually a dynamic import) so it runs once and its result is
 * shared; after a failure the next call tries again.
 * @param load - The loader
 * @returns Function that returns the shared load
 */
export function loadOnce<T>(load: () => Promise<T>): () => Promise<T> {
    let loading: Promise<T> | undefined;
    return () => {
        loading ??= load().catch((error: unknown) => {
            loading = undefined;
            throw error;
        });
        return loading;
    };
}

/** A {@link loadOnce} loader that also hands out its result synchronously once it has loaded */
export interface LoadedOnce<T> {
    /** Start the load, or join the one under way */
    readonly load: () => Promise<T>;
    /** The result, once it has loaded */
    readonly loaded: () => T | undefined;
    /**
     * Run `use` with the result: at once when it has loaded (callers keep
     * their order of work), otherwise after the load. A failed load goes to
     * `onError` and is tried again on the next call.
     */
    readonly use: (use: (value: T) => void, onError: (error: unknown) => void) => void;
}

/**
 * Wrap a loader like {@link loadOnce}, keeping its result for synchronous use
 * @param load - The loader
 * @returns The shared load, its result and a way to use it
 */
export function loadOnceKeeping<T>(load: () => Promise<T>): LoadedOnce<T> {
    let result: { readonly value: T } | undefined;
    const shared = loadOnce(async () => {
        const value = await load();
        result = { value };
        return value;
    });

    async function useAfterLoad(use: (value: T) => void, onError: (error: unknown) => void): Promise<void> {
        let value: T;
        try {
            value = await shared();
        } catch (error: unknown) {
            onError(error);
            return;
        }
        use(value);
    }

    return {
        load: shared,
        loaded: () => result?.value,
        use: (use, onError) => {
            if (result) {
                use(result.value);
                return;
            }
            void useAfterLoad(use, onError);
        },
    };
}
