/**
 * When the Map view draws its map again, and whether it looks at the
 * results anew (ADR-061). The map keeps where the player zoomed and moved
 * it unless the player asked for other shops: a search of theirs that
 * finds other shops fits the map to them. Anything else that changes what
 * it shows (the shop data's refresh, a search that finds the same shops,
 * a layer turned on or off, the player walking with Nearby around "me") is
 * drawn where the map looks. Pure.
 *
 * @module views/map-draw
 */

/** What the Map view drew for: the search asked, the shops it found, and where its Nearby circle is */
export interface MapSearch {
    /** The search as the player set it (fields and scope), as one text */
    readonly query: string;
    /** The shops of its results, as one text (`shopSetKey`) */
    readonly shops: string;
    /**
     * What else the map draws from the search that the player didn't ask
     * for anew, as one text: where Nearby measures from ("me" moves as they
     * walk). Drawn again where the map looks, never fitted
     */
    readonly around: string;
}

/**
 * What the map does: nothing (it shows that already), draw again where it
 * looks, or draw again fitted to the results
 */
export type MapDraw = 'none' | 'keep' | 'fit';

/**
 * A value as one text that only changes when the value does: objects' keys
 * sorted (a store may rebuild its state in another order), undefined left out
 * @param value - Plain data: the search's texts and scope
 * @returns Its canonical JSON
 */
export function canonicalJson(value: unknown): string {
    return JSON.stringify(value, (_key, part: unknown) => {
        if (typeof part !== 'object' || part === null || Array.isArray(part)) { return part; }
        return Object.fromEntries(Object.entries(part).toSorted(([a], [b]) => a.localeCompare(b)));
    });
}

/**
 * What the Map view's map does for a search
 * @param drawn - What it drew for last; undefined before it drew
 * @param now - The search now
 * @returns 'fit' the first time and when the player's search found other shops; 'none' when nothing it draws changed; else 'keep'
 */
export function mapDraw(drawn: MapSearch | undefined, now: MapSearch): MapDraw {
    if (!drawn) { return 'fit'; }
    const asked = drawn.query !== now.query;
    const found = drawn.shops !== now.shops;
    if (asked && found) { return 'fit'; }
    return asked || found || drawn.around !== now.around ? 'keep' : 'none';
}
