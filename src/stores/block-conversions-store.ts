/**
 * Block Conversions Store
 * 
 * Manages block-to-ingot conversion ratios (e.g., Diamond Block = 9 Diamonds).
 * Loads from block_conversions.json.
 * 
 * @module stores/block-conversions-store
 */

import * as v from 'valibot';

import { type BlockConversions, BlockConversionsSchema } from '../types.js';
import { getBlockConversionTable, setBlockConversionTable } from '../valuation/block-conversion-table.js';

// ============================================================================
// Block Conversions Store
// ============================================================================

/**
 * Centralized store for block-to-ingot conversion ratios.
 * 
 * These ratios are used to calculate block values from ingot values.
 * For example, if a Diamond is worth X emeralds, a Diamond Block is worth 9X.
 * 
 * @example
 * ```typescript
 * await blockConversionsStore.load();
 * const conversions = blockConversionsStore.get();
 * const diamondBlockRatio = conversions['diamond block']; // { base: 'diamond', multiplier: 9 }
 * ```
 */
class BlockConversionsStore {
    /** The page's block conversion table (valuation/block-conversion-table.ts) */
    readonly get = getBlockConversionTable;

    async load(): Promise<BlockConversions> {
        try {
            const response = await fetch('block_conversions.json');
            if (!response.ok) {
                console.warn('Failed to load fixed ratios, using defaults');
                return this.get();
            }
            const data: unknown = await response.json();
            const parsed = v.safeParse(BlockConversionsSchema, data);
            if (parsed.success) {
                this.set(parsed.output);
            } else {
                console.warn('Invalid block conversions format:', parsed.issues);
            }
            return this.get();
        } catch (error) {
            console.warn('Error loading block conversions:', error);
            return this.get();
        }
    }

    /**
     * Use conversions without fetching them, e.g. in tests. They are the page's
     * block conversion table (valuation/block-conversion-table.ts), which the item
     * identity helpers read.
     * @param conversions - Conversions validated with `BlockConversionsSchema`
     */
    set(conversions: BlockConversions): void {
        setBlockConversionTable(conversions);
    }
}

export const blockConversionsStore = new BlockConversionsStore();

// ============================================================================
// Convenience Functions
// ============================================================================

/**
 * Load block-to-ingot conversion ratios from block_conversions.json.
 * Used for calculating block values from ingot values (e.g., Diamond Block = 9 Diamonds).
 * 
 * @returns Promise resolving to BlockConversions map
 * 
 * @example
 * await loadFixedRatios();
 * // Now blockConversionsStore contains { 'diamond block': { base: 'diamond', multiplier: 9 } }
 */
export async function loadFixedRatios(): Promise<BlockConversions> {
    return blockConversionsStore.load();
}
