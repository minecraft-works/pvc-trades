/**
 * Personal Bookmarks UI Entry Module
 *
 * Kept tiny in the initial bundle (ADR-021): reads the initial badge count
 * from localStorage, wires the `#open-bookmarks` button (to the left of
 * Watchlist), and loads `bookmarks-dialog.ts` + `bookmarks-store.ts` on demand.
 *
 * @module bookmarks/bookmarks-ui-view
 */

import { loadOnce } from '../app/load-once.js';
import { STORAGE_KEYS } from '../constants/storage-keys.js';
import { toastLoadFailure } from '../rendering/toast.js';
import type { BookmarkDraft, BookmarkItem } from './bookmark-item.js';

/** Dependencies for the bookmarks UI module */
export interface BookmarksUIDependencies {
    /** Focus a bookmark on the map */
    readonly showOnMap: (bookmark: BookmarkItem) => void;
}

/** Public handler returned by {@link createBookmarksUIHandler} */
export interface BookmarksUIHandler {
    /** Refresh the header badge count */
    readonly updateBadge: (count?: number) => void;
    /** Wire the header button and dialog close button */
    readonly setup: () => void;
    /** Open the Bookmarks dialog (optionally prefilling the top Add form from a map right-click) */
    readonly open: (draft?: BookmarkDraft) => void;
    /** Open the Bookmarks dialog with an existing bookmark loaded in the Edit form */
    readonly edit: (id: string) => void;
    /** Reopen the Bookmarks dialog and focus a specific bookmark row (on Back from Map view) */
    readonly openAt: (id: string) => void;
    /** Prefetch the dialog chunk without opening it */
    readonly loadDialog: () => Promise<unknown>;
}

/**
 * Read the saved bookmark count without loading the store module
 * @returns Number of stored bookmarks, or 0
 */
function readStoredCount(): number {
    try {
        const stored = localStorage.getItem(STORAGE_KEYS.BOOKMARKS);
        if (stored === null) { return 0; }
        const parsed: unknown = JSON.parse(stored);
        return Array.isArray(parsed) ? parsed.length : 0;
    } catch {
        return 0;
    }
}

/**
 * Update the count badge on the Bookmarks header button
 * @param count - Bookmark count
 */
function renderBadge(count: number): void {
    const badge = document.querySelector('#bookmarks-badge');
    if (!badge) { return; }
    badge.textContent = String(count);
    badge.classList.toggle('hidden', count === 0);
}

function updateBadge(count?: number): void {
    renderBadge(count ?? readStoredCount());
}

/**
 * Create the Bookmarks UI handler
 * @param deps - Map navigation callback
 * @returns Handler
 */
export function createBookmarksUIHandler(deps: BookmarksUIDependencies): BookmarksUIHandler {
    const { showOnMap } = deps;
    const failed = toastLoadFailure('bookmarks');

    const loadDialog = loadOnce(async () => {
        const [{ createBookmarksDialog }, { bookmarksStore }] = await Promise.all([
            import('./bookmarks-dialog.js'),
            import('../stores/bookmarks-store.js'),
        ]);
        bookmarksStore.ensureLoaded();
        bookmarksStore.onChange(() => { renderBadge(bookmarksStore.getAll().length); });
        renderBadge(bookmarksStore.getAll().length);
        return createBookmarksDialog({ bookmarksStore, showOnMap });
    });

    function open(draft?: BookmarkDraft): void {
        loadDialog().then((dialog) => { dialog.open(draft); }).catch(failed);
    }

    function edit(id: string): void {
        loadDialog().then((dialog) => { dialog.edit(id); }).catch(failed);
    }

    function openAt(id: string): void {
        loadDialog().then((dialog) => { dialog.openAt(id); }).catch(failed);
    }

    function setup(): void {
        document.querySelector('#open-bookmarks')?.addEventListener('click', () => { open(); });
        document.querySelector('#close-bookmarks')?.addEventListener('click', () => {
            const dialog = document.querySelector('#bookmarks-dialog');
            if (dialog instanceof HTMLDialogElement) { dialog.close(); }
        });
        updateBadge();
    }

    return { updateBadge, setup, open, edit, openAt, loadDialog };
}
