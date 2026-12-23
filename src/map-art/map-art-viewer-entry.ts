/**
 * The history entry of the Map Art viewer (ADR-063): the picture it shows,
 * and what its ‹ › go through: the pictures of a row's item, or the Art
 * view's photos with a filter. Held next to the entry it follows (a view's
 * entry keeps working under it), so Back closes the viewer and Forward, or a
 * reload, opens it again on the same picture. Pure.
 *
 * @module map-art/map-art-viewer-entry
 */

import * as v from 'valibot';

/** Where the viewer's entry is kept in `history.state` */
const KEY = 'artViewer';

const ViewerEntrySchema = v.pipe(v.object({
    /** The picture shown: a map's hash, or a larger picture's key */
    picture: v.pipe(v.string(), v.nonEmpty()),
    /** Opened in the Art view with this filter (a picture pressed on the Map view) */
    show: v.optional(v.picklist(['shops', 'placed', 'all'])),
    /** Opened from an item (a trade row, trade details): its pictures, in the item's order, and its name */
    of: v.optional(v.pipe(v.object({ hashes: v.pipe(v.array(v.string()), v.readonly()), name: v.string() }), v.readonly())),
}), v.readonly());

/** What the viewer's entry holds */
export type ViewerEntry = v.InferOutput<typeof ViewerEntrySchema>;

/**
 * The viewer an entry shows, if it shows one
 * @param state - `history.state`
 * @returns It, or undefined for an entry without one
 */
export function readViewerEntry(state: unknown): ViewerEntry | undefined {
    if (typeof state !== 'object' || state === null || !(KEY in state)) { return undefined; }
    const parsed = v.safeParse(ViewerEntrySchema, state[KEY]);
    return parsed.success ? parsed.output : undefined;
}

/**
 * The history state of an entry that shows the viewer
 * @param current - `history.state` of the entry it is made from
 * @param entry - What the viewer shows
 * @returns The state, with the viewer
 */
export function viewerEntryState(current: unknown, entry: ViewerEntry): object {
    const base = typeof current === 'object' && current !== null ? current : {};
    return { ...base, [KEY]: entry };
}
