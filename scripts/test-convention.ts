/**
 * Which source files the unit tests answer for (ADR-053): the one definition
 * that vitest.config.js (coverage) and scripts/check-test-presence.ts (every
 * such file has a test) share.
 *
 * A browser-tested module draws or wires the page: the DOM, Leaflet, lazy
 * entries. The E2E scenarios cover it, so unit coverage leaves it out and it
 * needs no unit test. It is one by its name or folder, or by the short list
 * below. Everything else in src/ and workers/ is pure or Worker logic: it
 * needs a test next to it, and coverage measures it. A top-level
 * scripts/*.ts is a command-line entry (knip's entries too); the modules it
 * uses (sub-folders) are measured. A file with a unit test of its own is
 * always measured, whatever its name.
 *
 * @module scripts/test-convention
 */

import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** File name endings of browser-tested modules */
const UI_SUFFIXES = [
    '-view.ts',
    '-viewer.ts',
    '-dialog.ts',
    '-dialogs.ts',
    '-page.ts',
    '-panel.ts',
    '-setup.ts',
    '-lazy.ts',
    '-loader.ts',
    '.worker.ts'
] as const;

/** Folders of browser-tested modules: wiring, drawing, live navigation and the field menus */
const UI_FOLDERS = ['src/app/', 'src/rendering/', 'src/navigation/', 'src/quick-search/'] as const;

/**
 * Browser-tested modules whose name does not say so. Keep it short: name a
 * new DOM module `*-view.ts` (or another ending above) instead of adding it.
 */
const UI_FILES: readonly string[] = [
    'src/main.ts',
    'src/cart/cart-actions.ts',
    'src/cart/cart-share.ts',
    'src/cart/cart-undo.ts',
    'src/cart/cheaper-cart-notice.ts',
    'src/cart/route-copy.ts',
    'src/cart/route-timeline.ts',
    'src/dialogs/dialog-utilities.ts',
    'src/dialogs/flip-alert-toggle.ts',
    'src/dialogs/help-content.ts',
    'src/dialogs/help-samples.ts',
    'src/dialogs/tab-swipe.ts',
    'src/dialogs/trade-details.ts',
    'src/favorites/alert-delivery.ts',
    'src/favorites/alert-notifications.ts',
    'src/favorites/alert-notifier.ts',
    'src/favorites/alert-trigger.ts',
    'src/favorites/alert-sound.ts',
    'src/favorites/favorites-alert-fields.ts',
    'src/favorites/favorites-list-input.ts',
    'src/favorites/favorites-list.ts',
    'src/favorites/favorites-ui.ts',
    'src/map/leaflet.ts',
    'src/map/outside-gestures.ts',
    'src/map/player-layer.ts',
    'src/map/shop-map-groups.ts',
    'src/map/shop-map-info.ts',
    'src/map/shop-map-markers.ts',
    'src/map/shop-map-players.ts',
    'src/map/shop-map-tiles.ts',
    'src/map-art/map-art-arrange.ts',
    'src/map-art/map-art-arrange-mode.ts',
    'src/map-art/map-art-cards.ts',
    'src/map-art/map-art-group-edit.ts',
    'src/map-art/map-art-marks.ts',
    'src/map-art/map-art-rows.ts',
    'src/map-art/map-art-sort-menu.ts',
    'src/pwa/register.ts',
    'src/pwa/service-worker.ts',
    'src/search/search-sort.ts',
    'src/sync/sync-connection.ts',
    'src/sync/sync-stores.ts',
    'src/telemetry/rum.ts',
    'src/telemetry/session.ts'
];

const UI_FILE_SET = new Set(UI_FILES);

/**
 * Order of paths, the same on every machine
 * @param a - A path
 * @param b - Another
 * @returns Negative when a comes first
 */
export function byPath(a: string, b: string): number {
    return a.localeCompare(b, 'en');
}

/** Folders whose TypeScript the convention covers */
const SOURCE_FOLDERS = ['src', 'workers', 'scripts'] as const;

/**
 * Whether a path is a unit test or what unit tests share
 * @param file - Path from the repository root, with forward slashes
 * @returns True for `*.test.ts` and `src/test-fixtures.ts`
 */
export function isTestFile(file: string): boolean {
    return file.endsWith('.test.ts') || file === 'src/test-fixtures.ts';
}

/**
 * The unit test that belongs to a source file
 * @param file - Path from the repository root, e.g. `src/cart/static-route.ts`
 * @returns The sibling test's path, e.g. `src/cart/static-route.test.ts`
 */
export function testFileFor(file: string): string {
    return file.replace(/\.ts$/u, '.test.ts');
}

/**
 * Whether a module is covered by the browser tests instead of unit tests
 * @param file - Path from the repository root, with forward slashes
 * @returns True for a DOM, wiring or lazy-entry module of the page
 */
export function isUiModule(file: string): boolean {
    if (!file.startsWith('src/')) {
        return false;
    }
    if (UI_FILE_SET.has(file) || file.endsWith('/index.ts')) {
        return true;
    }
    return UI_SUFFIXES.some(suffix => file.endsWith(suffix)) || UI_FOLDERS.some(folder => file.startsWith(folder));
}

/**
 * Whether a script is a command-line entry: a top-level `scripts/*.ts`
 * @param file - Path from the repository root, with forward slashes
 * @returns True for a script run by npm or by hand
 */
export function isCliScript(file: string): boolean {
    return /^scripts\/[^/]+\.ts$/u.test(file);
}

/**
 * Whether a source file needs a unit test of its own: src/ and workers/
 * code that is not browser-tested (modules of only types and constants are let off by the check)
 * @param file - Path from the repository root, with forward slashes
 * @returns True when the test-presence check asks for a sibling test
 */
export function needsUnitTest(file: string): boolean {
    return (file.startsWith('src/') || file.startsWith('workers/')) && !isTestFile(file) && !file.endsWith('.d.ts')
        && !isUiModule(file);
}

/**
 * Whether unit coverage measures a source file
 * @param file - Path from the repository root, with forward slashes
 * @param hasTest - Whether its sibling test exists
 * @returns True unless it is a test, a declaration, or browser-tested or a
 *   command-line entry without a unit test of its own
 */
export function isMeasured(file: string, hasTest: boolean): boolean {
    if (isTestFile(file) || file.endsWith('.d.ts')) {
        return false;
    }
    return hasTest || !(isUiModule(file) || isCliScript(file));
}

/**
 * Every TypeScript file of the source folders
 * @param root - Repository root
 * @returns Paths from the root with forward slashes, sorted
 */
export function listSourceFiles(root: string): string[] {
    return SOURCE_FOLDERS.flatMap(folder => globSync(`${folder}/**/*.ts`, { cwd: root }))
        .map(file => file.replaceAll('\\', '/'))
        .toSorted(byPath);
}

/**
 * The files unit coverage measures (vitest.config.js)
 * @param root - Repository root
 * @returns Paths from the root, sorted
 */
export function listMeasuredFiles(root: string): string[] {
    const files = listSourceFiles(root);
    const present = new Set(files);
    return files.filter(file => isMeasured(file, present.has(testFileFor(file))));
}

/**
 * Whether a test file changes what later files in the same worker would see:
 * it mocks or reloads modules (a mocked module stays loaded), redefines a global, or
 * stubs one without restoring it. Such a file runs in the isolated project.
 * @param source - The test file's text
 * @returns True when it needs a fresh module graph and globals
 */
export function needsIsolation(source: string): boolean {
    return /\bvi\.(?:do)?[mM]ock\(|\bvi\.resetModules\(|defineProperty\(globalThis\b/u.test(source)
        || (source.includes('vi.stubGlobal(') && !source.includes('vi.unstubAllGlobals()'));
}

/**
 * The page's unit tests (src/, tools/) that must run isolated (vitest.config.js)
 * @param root - Repository root
 * @returns Paths from the root, sorted
 */
export function listIsolatedPageTests(root: string): string[] {
    return ['src', 'tools'].flatMap(folder => globSync(`${folder}/**/*.test.ts`, { cwd: root }))
        .map(file => file.replaceAll('\\', '/'))
        .filter(file => needsIsolation(readFileSync(path.join(root, file), 'utf8')))
        .toSorted(byPath);
}
