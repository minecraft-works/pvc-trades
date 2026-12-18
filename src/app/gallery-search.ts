/**
 * The search as the gallery views read it (ADR-058): the fields as typed and
 * their pills. Only lazy code (Map Art, Collectables) uses it.
 *
 * @module app/gallery-search
 */

import { searchScopeStore } from '../stores/index.js';
import type { GallerySearch } from '../views/gallery-filter.js';
import { readSearchFields } from './dom.js';

/**
 * The search now
 * @returns The Buying and Paying fields and the scope
 */
export function readGallerySearch(): GallerySearch {
    return { ...readSearchFields(), scope: searchScopeStore.get() };
}
