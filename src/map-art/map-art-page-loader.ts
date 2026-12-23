/**
 * Opens the Map Art view for the rows (map-art-rows.ts), loading its code on
 * demand (ADR-021): the view's code stays out of the history updates' chunk,
 * and the rows know only {@link MapArtPageOpener}. A failed load is told and
 * tried again at the next use. It keeps the viewer's history entries
 * (ADR-063) from the rows' start, so Back or Forward to a picture, or a
 * reload on one, opens it again whether the view's code is in yet or not.
 *
 * @module map-art/map-art-page-loader
 */

import type { App } from '../app/app.js';
import { loadOnceKeeping } from '../app/load-once.js';
import { createModalHistory, type ModalHistory } from '../app/modal-history.js';
import { toastLoadFailure } from '../rendering/toast.js';
import type * as MapArtPage from './map-art-page.js';
import type { MapArtPageOpener } from './map-art-rows.js';
import { readViewerEntry, type ViewerEntry, viewerEntryState } from './map-art-viewer-entry.js';

/**
 * The Map Art view, loaded at its first use
 * @returns Its opener
 */
export function createMapArtPageLoader(): MapArtPageOpener {
    const page = loadOnceKeeping(async () => import('./map-art-page.js'));
    const failed = toastLoadFailure('the map art');
    let viewer: ModalHistory<ViewerEntry> | undefined;
    const entries = (app: App): ModalHistory<ViewerEntry> => {
        viewer ??= createModalHistory<ViewerEntry>({
            read: readViewerEntry,
            write: viewerEntryState,
            // Its code can't be had (told): the entry, which can't show it, is left
            show: (entry) => { usePage(app, (loaded) => { loaded.showViewerEntry(app, entry); }, () => { viewer?.dismiss(); }); },
            hide: () => { page.loaded()?.hideViewer(); },
        });
        return viewer;
    };
    // The view's code, connected to the viewer's entries
    const usePage = (app: App, use: (loaded: typeof MapArtPage) => void, onFail?: () => void): void => {
        page.use((loaded) => {
            loaded.connectViewer(entries(app));
            use(loaded);
        }, (error) => {
            failed(error);
            onFail?.();
        });
    };
    return {
        show: (app, wanted, onFail) => {
            usePage(app, (loaded) => { if (wanted()) { loaded.showMapArtPage(app); } }, onFail);
        },
        hide: () => { page.loaded()?.hideMapArtPage(); },
        searched: (app) => { page.loaded()?.followSearch(app); },
        layerMarks: async (app, show) => {
            const loaded = await page.load();
            loaded.connectViewer(entries(app));
            return loaded.layerMarks(app, show);
        },
        openPicturesOf: (app, item) => {
            const [first] = item.hashes;
            if (first !== undefined) { entries(app).open({ picture: first, of: item }); }
        },
        resume: (app) => { entries(app).resume(); },
    };
}
