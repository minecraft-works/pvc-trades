/**
 * The part of a Workers KV namespace the shops and sync Workers use: the
 * admin shops' namespace holds the mapper's copy (admin-shops.ts) and the
 * shops reported from the game (reported-shops.ts).
 *
 * @module workers/shops/kv-store
 */

/** A KV namespace, as far as these Workers use it */
export interface KvStore {
    readonly get: (key: string) => Promise<string | null | undefined>;
    readonly put: (key: string, value: string) => Promise<void>;
}
