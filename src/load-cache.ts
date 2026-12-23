/**
 * Data loaded once and shared, by key, where a failed load is forgotten: the
 * next call tries again instead of handing out the failure for the rest of
 * the visit (ADR-067 §4). For data a view asks for (the map art index, the
 * item textures, what the game mods saw); code chunks use `loadOnce()`
 * (`app/load-once.ts`), which forgets a rejected import the same way.
 *
 * @module load-cache
 */

/**
 * Run a load, a failure counting as nothing loaded
 * @param load - Loads the value
 * @returns The value, or undefined when loading threw
 */
async function attempt<T>(load: () => Promise<T | undefined>): Promise<T | undefined> {
    try {
        return await load();
    } catch {
        return undefined;
    }
}

/** Values loaded once by key; a load that throws or gives undefined is forgotten */
export class LoadCache<T> {
    readonly #entries = new Map<string, Promise<T | undefined>>();
    /** Who waits for a key's value ({@link whenLoaded}) */
    readonly #waiting = new Map<string, ((value: T) => void)[]>();

    /**
     * The value of a key: the load under way or done, else a new one
     * @param key - Its key
     * @param load - Loads it; undefined (or a throw) when it can't be had
     * @returns The value, or undefined when this load failed (the next call loads again)
     *
     * @example
     * const pictures = new LoadCache<Uint8Array>();
     * await pictures.load(hash, () => fetchPicture(hash)); // undefined offline, fetched again next time
     */
    async load(key: string, load: () => Promise<T | undefined>): Promise<T | undefined> {
        let entry = this.#entries.get(key);
        if (!entry) {
            entry = attempt(load).then((value) => {
                if (value !== undefined) { this.#loadedNow(key, value); }
                return value;
            });
            this.#entries.set(key, entry);
        }
        const value = await entry;
        // Forgotten once, by the load that failed: a newer one put in meanwhile stays
        if (value === undefined && this.#entries.get(key) === entry) { this.#entries.delete(key); }
        return value;
    }

    /**
     * The load of a key, if one is under way or done
     * @param key - Its key
     * @returns It, or undefined
     */
    loaded(key: string): Promise<T | undefined> | undefined {
        return this.#entries.get(key);
    }

    /**
     * A key's value once some load of it succeeds: the one loaded, or the
     * next that does (for what can't start without it and must not give up
     * after a failure: the rows' map art icons, once the view loaded the index)
     * @param key - Its key
     * @returns The value; never settles while no load of the key succeeds
     */
    async whenLoaded(key: string): Promise<T> {
        const entry = this.#entries.get(key);
        if (!entry) {
            return new Promise<T>((resolve) => { this.#waiting.set(key, [...(this.#waiting.get(key) ?? []), resolve]); });
        }
        // A failed load was forgotten by now: wait for the next one
        return await entry ?? this.whenLoaded(key);
    }

    /**
     * Put a value in place of a key's loaded one (a change made here, shown at once)
     * @param key - Its key
     * @param value - The new value
     */
    put(key: string, value: T): void {
        this.#entries.set(key, Promise.resolve(value));
        this.#loadedNow(key, value);
    }

    /**
     * Hand a key's value to who waits for it
     * @param key - Its key
     * @param value - The value
     */
    #loadedNow(key: string, value: T): void {
        const waiting = this.#waiting.get(key) ?? [];
        this.#waiting.delete(key);
        for (const resolve of waiting) { resolve(value); }
    }
}
