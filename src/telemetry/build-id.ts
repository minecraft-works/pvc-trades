/**
 * Build id for telemetry, derived from the content hash in the name of the
 * main chunk (`assets/index-<hash>.js`). It changes exactly when the app's
 * code does, so it needs no build-time define: a define would put the commit
 * into the bundle and make every deploy a new service worker version (ADR-026).
 *
 * @module telemetry/build-id
 */

/** Build id when the code does not come from a built chunk (dev server, unit tests) */
const DEV_BUILD_ID = 'dev';

/** The hash in a built chunk's file name: `index-DfKx3_aB.js` */
const CHUNK_HASH: Readonly<RegExp> = /\/[\w.]+-(?<hash>[\w-]{8})\.js$/;

/**
 * Build id of the chunk a module was loaded from.
 * @param moduleUrl - `import.meta.url` of a module in the main chunk
 * @returns The chunk's content hash, or 'dev' when the URL is not a built chunk
 */
export function buildIdFromUrl(moduleUrl: string): string {
    const path = moduleUrl.split(/[?#]/, 1)[0] ?? '';
    return CHUNK_HASH.exec(path)?.groups?.['hash'] ?? DEV_BUILD_ID;
}
