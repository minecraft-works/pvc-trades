/**
 * Fetching one of the settings files next to the page (block_conversions.json,
 * core_currencies.json) for its store.
 *
 * @module stores/settings-file
 */

import * as v from 'valibot';

/**
 * Fetch a settings file and validate it
 * @param file - File name, relative to the page
 * @param schema - Schema the file must match
 * @returns Its content, or undefined (with a warning) when it is missing, unreachable or invalid,
 *   so the store keeps what it has
 *
 * @example
 * const blocks = await fetchSettingsFile('core_currencies.json', v.array(v.string()));
 */
export async function fetchSettingsFile<T>(file: string, schema: v.GenericSchema<unknown, T>): Promise<T | undefined> {
    try {
        const response = await fetch(file);
        const parsed = v.safeParse(schema, response.ok ? await response.json() : undefined);
        if (parsed.success) { return parsed.output; }
        console.warn(`Could not use ${file}, keeping the defaults:`, response.ok ? parsed.issues : response.status);
    } catch (error) {
        console.warn(`Could not load ${file}, keeping the defaults:`, error);
    }
    return undefined;
}
