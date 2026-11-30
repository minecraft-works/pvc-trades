/**
 * Vite plugin that builds the service worker (ADR-026) after the app: it
 * lists the files to precache (the build's output plus the public files that
 * ship, but never the shop data), hashes their names and contents into a version, and bundles
 * src/pwa/service-worker.ts with that list into `sw.js` as a classic script.
 *
 * @module scripts/vite-plugin-pwa
 */

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { build, type Plugin, type ResolvedConfig } from 'vite';

/** Options for {@link pwaServiceWorker} */
export interface PwaPluginOptions {
    /** Service worker entry, relative to the project root */
    readonly entry: string;
}

/** Content of a precached file: a chunk's code, an asset's or a public file's bytes */
export type FileContent = string | Uint8Array;

/** Public files that are never precached: the shop data is cached separately, and only when fetched */
const NOT_PRECACHED = new Set(['data.json', 'sw.js']);

/**
 * Files below a directory, relative to it, with `/` separators
 * @param directory - Directory to list
 * @returns Relative file paths
 */
function listFiles(directory: string): string[] {
    return readdirSync(directory, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile())
        .map(entry => path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
}

/**
 * Whether a built file belongs in the precache
 * @param name - Path relative to the output directory
 * @returns False for source maps, Vite metadata and excluded files
 */
export function isPrecached(name: string): boolean {
    return !name.endsWith('.map') && !name.startsWith('.vite/') && !NOT_PRECACHED.has(name);
}

/**
 * Version of a build: a hash over the name and content of every precached
 * file, so `sw.js` (which contains it) changes exactly when what it serves
 * does, and a change to a file without a hashed name (index.html, config.json)
 * is a new version too
 * @param files - Precached files by name
 * @returns First 10 hex digits of a SHA-256
 */
export function versionOf(files: ReadonlyMap<string, FileContent>): string {
    const hash = createHash('sha256');
    for (const name of [...files.keys()].toSorted((a, b) => a.localeCompare(b, 'en'))) {
        const content = files.get(name) ?? '';
        const bytes = typeof content === 'string' ? Buffer.from(content) : content;
        // Name and length first, so content can't pass for another file's name
        hash.update(`${name}\n${String(bytes.length)}\n`);
        hash.update(bytes);
    }
    return hash.digest('hex').slice(0, 10);
}

/**
 * The shops Worker URL from config.json, which the service worker serves offline
 * @param publicDir - Public directory
 * @returns `dataUrl`, or '' when config.json has none
 */
function shopsUrl(publicDir: string): string {
    const config: unknown = JSON.parse(readFileSync(path.join(publicDir, 'config.json'), 'utf8'));
    const url = typeof config === 'object' && config !== null && 'dataUrl' in config ? config.dataUrl : undefined;
    return typeof url === 'string' ? url : '';
}

/**
 * Build `sw.js` into the output directory after each production build.
 * @param options - Service worker entry and build id
 * @returns Vite plugin (build only)
 */
export function pwaServiceWorker(options: PwaPluginOptions): Plugin {
    let config: ResolvedConfig | undefined;
    return {
        name: 'pvc-pwa-service-worker',
        apply: 'build',
        configResolved(resolved) {
            config = resolved;
        },
        async writeBundle(_output, bundle) {
            if (!config) { return; }
            const publicDir = config.publicDir;
            const contents = new Map<string, FileContent>();
            for (const file of publicDir ? listFiles(publicDir).filter(name => isPrecached(name)) : []) {
                contents.set(file, readFileSync(path.join(publicDir, file)));
            }
            for (const [name, output] of Object.entries(bundle)) {
                if (isPrecached(name)) { contents.set(name, output.type === 'chunk' ? output.code : output.source); }
            }
            const files = [...contents.keys()].toSorted((a, b) => a.localeCompare(b, 'en'));
            const version = versionOf(contents);
            await build({
                configFile: false,
                root: config.root,
                publicDir: false,
                logLevel: 'warn',
                define: {
                    __PRECACHE__: JSON.stringify(files),
                    __SW_VERSION__: JSON.stringify(version),
                    __SHOPS_URL__: JSON.stringify(publicDir ? shopsUrl(publicDir) : ''),
                },
                build: {
                    outDir: config.build.outDir,
                    emptyOutDir: false,
                    copyPublicDir: false,
                    minify: true,
                    sourcemap: false,
                    lib: {
                        entry: path.resolve(config.root, options.entry),
                        formats: ['iife'],
                        name: 'pvcServiceWorker',
                        fileName: () => 'sw.js',
                    },
                },
            });
            config.logger.info(`Service worker: ${String(files.length)} files precached, version ${version}`);
        },
    };
}
