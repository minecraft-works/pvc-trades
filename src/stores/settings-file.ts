/**
 * Fetching one of the settings files next to the page (block_conversions.json,
 * core_currencies.json) for its store.
 *
 * @module stores/settings-file
 */

import * as g from '../guards.js';

/**
 * Fetch a settings file and validate it
 * @param file - File name, relative to the page
 * @param guard - What the file must contain
 * @returns Its content, or undefined (with a warning) when it is missing, unreachable or invalid,
 *   so the store keeps what it has
 *
 * @example
 * const blocks = await fetchSettingsFile('core_currencies.json', g.array(g.string));
 */
export async function fetchSettingsFile<T>(file: string, guard: g.Guard<T>): Promise<T | undefined> {
    try {
        const response = await fetch(file);
        const content = g.validate(guard, response.ok ? await response.json() : undefined);
        if (content !== undefined) { return content; }
        console.warn(`Could not use ${file}, keeping the defaults:`, response.ok ? 'invalid content' : response.status);
    } catch (error) {
        console.warn(`Could not load ${file}, keeping the defaults:`, error);
    }
    return undefined;
}
