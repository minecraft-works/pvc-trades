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
