/**
 * docs/contracts/constants.json (ADR-051): the numbers the website, the
 * Workers and the game mod must agree on, under the names the contracts give
 * them, so the mod's tests can compare its own with them.
 *
 * @module scripts/contracts/contract-constants
 */

import { COLLECTABLES_VERSION } from '../../src/contracts/collectables.js';
import { BOOKMARK_NEAR_DISTANCE, MAP_ART_PACING, PRESENCE_TRAVEL_MODES, RATE_LIMITS, SYNC_LIMITS } from '../../src/contracts/limits.js';
import { ARRIVAL_DISTANCE, ARRIVAL_DWELL_MS } from '../../src/contracts/route.js';
import { SERVER_ITEM_RULES } from '../../src/contracts/server-items.js';
import { SHOP_DEALS_VERSION } from '../../src/contracts/shop-deals.js';
import { SYNC_PROTOCOL_VERSION } from '../../src/contracts/sync-messages.js';
import { PAIRING_ALPHABET } from '../../src/contracts/sync-tokens.js';
import { COLLECTION_LIMITS } from '../../src/contracts/sync-values.js';

/** The constants as they are in the code */
export const CONTRACT_CONSTANTS = {
    ARRIVAL_DISTANCE,
    ARRIVAL_DWELL_MS,
    SYNC_PROTOCOL_VERSION,
    SYNC_LIMITS,
    COLLECTION_LIMITS,
    PAIRING_ALPHABET,
    RATE_LIMITS,
    MAP_ART_PACING,
    SHOP_DEALS_VERSION,
    PRESENCE_TRAVEL_MODES,
    SERVER_ITEM_RULES,
    COLLECTABLES_VERSION,
    BOOKMARK_NEAR_DISTANCE,
} as const;

/** Where the file is, from the repository root */
export const CONSTANTS_PATH = 'docs/contracts/constants.json';

/**
 * The text of docs/contracts/constants.json
 * @returns JSON, two spaces, a newline at the end
 */
export function contractConstantsText(): string {
    const document = {
        $comment: 'Generated from src/contracts by npm run contracts:generate (ADR-051); do not edit. Times in ms unless named otherwise.',
        ...CONTRACT_CONSTANTS,
    };
    return `${JSON.stringify(document, undefined, 2)}\n`;
}
