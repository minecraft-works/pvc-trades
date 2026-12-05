/**
 * Search and filtering utilities
 * @module search
 */

export { createDeviationLookup, type DeviationResult } from './deviation.js';
export type {
    SearchSortHandler,
} from './search-sort.js';
export {
    createSearchSortHandler,
    updateClearButtonVisibility,
} from './search-sort.js';
