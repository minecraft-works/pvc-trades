import path from 'node:path';

import { describe, expect, test } from 'vitest';

import { isCliScript, isMeasured, isUiModule, listIsolatedPageTests, listMeasuredFiles, listSourceFiles, needsIsolation, needsUnitTest, testFileFor } from './test-convention.js';

describe('isUiModule', () => {
    test.each([
        'src/bulk/bulk-plan-view.ts',
        'src/map-art/map-art-viewer.ts',
        'src/cart/cart-dialog.ts',
        'src/dialogs/rates-flips-dialogs.ts',
        'src/map-art/map-art-page.ts',
        'src/dialogs/flips-panel.ts',
        'src/app/cart-setup.ts',
        'src/app/maps-lazy.ts',
        'src/map/player-feed-loader.ts',
        'src/data-loader/shop-data.worker.ts',
        'src/cart/index.ts',
        'src/app/keyboard.ts',
        'src/rendering/trade-cells.ts',
        'src/navigation/nav-map.ts',
        'src/quick-search/field-menu.ts',
        'src/main.ts',
        'src/sync/sync-connection.ts',
    ])('%s is browser-tested', (file) => {
        expect(isUiModule(file)).toBe(true);
    });

    test.each([
        'src/cart/static-route.ts',
        'src/sync/sync-engine.ts',
        'src/valuation/valuation.ts',
        'src/library.ts',
        'src/contracts/sync-messages.ts',
        // Only the page has DOM modules: a Worker's entry is its tested logic
        'workers/sync/index.ts',
        'scripts/history/snapshot-job.ts',
    ])('%s is not', (file) => {
        expect(isUiModule(file)).toBe(false);
    });
});

describe('needsUnitTest', () => {
    test('asks for a test of pure and Worker code only', () => {
        expect(needsUnitTest('src/cart/static-route.ts')).toBe(true);
        expect(needsUnitTest('workers/sync/session.ts')).toBe(true);
        expect(needsUnitTest('src/cart/cart-dialog.ts')).toBe(false);
        expect(needsUnitTest('src/cart/static-route.test.ts')).toBe(false);
        expect(needsUnitTest('src/test-fixtures.ts')).toBe(false);
        expect(needsUnitTest('src/test-globals.d.ts')).toBe(false);
        expect(needsUnitTest('scripts/history/snapshot-job.ts')).toBe(false);
        expect(needsUnitTest('tools/chatlog/parser.ts')).toBe(false);
    });
});

describe('isMeasured', () => {
    test('measures pure, Worker and script modules, tested or not', () => {
        expect(isMeasured('src/cart/static-route.ts', true)).toBe(true);
        expect(isMeasured('src/cart/cart-route.ts', false)).toBe(true);
        expect(isMeasured('workers/sync/session.ts', false)).toBe(true);
        expect(isMeasured('scripts/history/stub-client.ts', false)).toBe(true);
    });

    test('leaves out browser-tested modules and command-line scripts, unless they have a unit test', () => {
        expect(isMeasured('src/cart/cart-dialog.ts', false)).toBe(false);
        expect(isMeasured('scripts/fetch-data.ts', false)).toBe(false);
        expect(isMeasured('src/rendering/virtual-list.ts', true)).toBe(true);
        expect(isMeasured('scripts/parse-safety.ts', true)).toBe(true);
    });

    test('never measures tests and declarations', () => {
        expect(isMeasured('src/cart/static-route.test.ts', false)).toBe(false);
        expect(isMeasured('src/test-fixtures.ts', false)).toBe(false);
        expect(isMeasured('src/test-globals.d.ts', false)).toBe(false);
    });
});

describe('isCliScript and testFileFor', () => {
    test('a top-level script is a command-line entry; its sub-folders hold the modules it uses', () => {
        expect(isCliScript('scripts/history-snapshot.ts')).toBe(true);
        expect(isCliScript('scripts/history/snapshot-job.ts')).toBe(false);
        expect(isCliScript('src/main.ts')).toBe(false);
    });

    test('a test sits next to its module', () => {
        expect(testFileFor('src/cart/static-route.ts')).toBe('src/cart/static-route.test.ts');
    });
});

describe('needsIsolation', () => {
    test.each([
        ['mocks a module', "vi.mock('../library.js', () => ({}));"],
        ['mocks one later', "vi.doMock('./a.js');"],
        ['reloads modules', 'vi.resetModules();'],
        ['redefines a global', "Object.defineProperty(globalThis, 'localStorage', { value: {} });"],
        ['stubs a global for good', "vi.stubGlobal('fetch', vi.fn());"],
    ])('isolates a test that %s', (_case, source) => {
        expect(needsIsolation(source)).toBe(true);
    });

    test('shares the worker with a test that restores what it stubs, or only spies', () => {
        expect(needsIsolation("vi.stubGlobal('fetch', vi.fn());\nafterEach(() => { vi.unstubAllGlobals(); });")).toBe(false);
        expect(needsIsolation('vi.mocked(fetch).mockResolvedValue(response);\nvi.spyOn(console, "warn");')).toBe(false);
    });
});

describe('on this repository', () => {
    const root = path.join(import.meta.dirname, '..');

    test('lists the source files with forward slashes', () => {
        const files = listSourceFiles(root);
        expect(files).toContain('scripts/test-convention.ts');
        expect(files).toContain('src/cart/static-route.ts');
        expect(files.some(file => file.includes('\\'))).toBe(false);
    });

    test('measures the pure cart code the game mod mirrors, and no DOM module', () => {
        const measured = listMeasuredFiles(root);
        expect(measured).toEqual(expect.arrayContaining(['src/cart/static-route.ts', 'src/cart/cart-order.ts', 'src/cart/route-text.ts']));
        expect(measured).not.toContain('src/cart/cart-dialog.ts');
        expect(measured).not.toContain('scripts/fetch-data.ts');
    });

    test('isolates the store tests, which keep state in modules and localStorage', () => {
        expect(listIsolatedPageTests(root)).toContain('src/stores/favorites-store.test.ts');
    });
});
