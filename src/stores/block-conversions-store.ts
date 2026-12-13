/**
 * Block Conversions Store
 * 
 * Manages block-to-ingot conversion ratios (e.g., Diamond Block = 9 Diamonds).
 * Loads from block_conversions.json.
 * 
 * @module stores/block-conversions-store
 */

import { type BlockConversions, BlockConversionsSchema } from '../valuation/block-conversions.js';
import { fetchSettingsFile } from './settings-file.js';

// ============================================================================
// Block Conversions Store
// ============================================================================

/**
 * Centralized store for block-to-ingot conversion ratios.
 * 
 * These ratios are used to calculate block values from ingot values.
 * For example, if a Diamond is worth X emeralds, a Diamond Block is worth 9X.
 * The page passes them to the valuation and item identity helpers as part of
 * its valuation settings (stores/valuation-settings.ts).
 * 
 * @example
 * ```typescript
 * await blockConversionsStore.load();
 * const conversions = blockConversionsStore.get();
 * const diamondBlockRatio = conversions['diamond block']; // { base: 'diamond', multiplier: 9 }
 * ```
 */
class BlockConversionsStore {
    private conversions: Readonly<BlockConversions> = {};

    /**
     * The conversions in use
     * @returns The conversions last loaded or set, none before that
     */
    get(): Readonly<BlockConversions> {
        return this.conversions;
    }

    /**
     * Use conversions without fetching them, e.g. in tests
     * @param conversions - Conversions validated with `BlockConversionsSchema`
     */
    set(conversions: Readonly<BlockConversions>): void {
        this.conversions = conversions;
    }

    /**
     * Load block_conversions.json; keeps the conversions it has when the file is missing or invalid
     * @returns The conversions now used
     */
    async load(): Promise<Readonly<BlockConversions>> {
        const conversions = await fetchSettingsFile('block_conversions.json', BlockConversionsSchema);
        if (conversions) { this.set(conversions); }
        return this.get();
    }
}

export const blockConversionsStore = new BlockConversionsStore();