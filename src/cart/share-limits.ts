/**
 * Limits of shareable cart links (ADR-031). They are part of the public link
 * format. They live here and not in `src/constants/` because everything in
 * `src/constants/thresholds.ts` ends up in the initial bundle, and only the lazy share code
 * needs these (ADR-021).
 *
 * @module cart/share-limits
 */

/** What a link may carry; a decoder refuses anything beyond it */
export const SHARE = {
    /** The URL fragment a shared cart travels in, followed by `<version>.<payload>`; app/share-setup.ts writes it out */
    FRAGMENT_PREFIX: '#cart=',
    /** Most trades in one shared cart */
    MAX_ITEMS: 60,
    /** Longest trade key a link may carry */
    MAX_KEY_CHARS: 200,
    /** Highest quantity of one trade */
    MAX_QUANTITY: 9999,
    /** Longest cart title */
    MAX_TITLE_CHARS: 60,
    /** Longest payload accepted, so links stay under 8 kB */
    MAX_ENCODED_CHARS: 6000,
    /** Most bytes a payload may inflate to; reading stops there (zip-bomb guard) */
    MAX_DECODED_BYTES: 64 * 1024,
    /** Links longer than this get a warning: some chat apps cut long links */
    WARN_CHARS: 2000,
} as const;
