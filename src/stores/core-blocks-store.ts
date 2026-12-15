/**
 * Core Blocks Store
 * 
 * Manages the list of core currency blocks used for ratio calculations.
 * Loads from core_currencies.json.
 * 
 * @module stores/core-blocks-store
 */

import * as g from '../guards.js';
import { fetchSettingsFile } from './settings-file.js';

// ============================================================================
// Core Blocks Store
// ============================================================================

/**
 * Centralized store for core currency blocks.
 * 
 * Core blocks are the base currencies used for exchange rate calculations
 * (e.g., Emerald Block, Diamond Block, Gold Block, Iron Block, Netherite Ingot).
 * 
 * @example
 * ```typescript
 * await coreBlocksStore.load();
 * const blocks = coreBlocksStore.get();
 * const isCoreBlock = blocks.includes('Diamond Block');
 * ```
 */
class CoreBlocksStore {
    private blocks: string[] = [];

    get(): string[] {
        return this.blocks;
    }

    /**
     * Load core_currencies.json; keeps the blocks it has when the file is missing or not a list of names
     * @returns The core blocks now used
     */
    async load(): Promise<string[]> {
        const blocks = await fetchSettingsFile('core_currencies.json', g.array(g.string));
        if (blocks) { this.set(blocks); }
        return this.blocks;
    }

    /**
     * Use a list of core blocks without fetching it, e.g. in tests
     * @param blocks - Core block names
     */
    set(blocks: string[]): void {
        this.blocks = blocks;
    }
}

export const coreBlocksStore = new CoreBlocksStore();