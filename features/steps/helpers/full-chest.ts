/**
 * Full chests in the shop data of a scenario (ADR-038)
 */
import { getMaxStackSize } from '../../../src/chest-space';

/** Slots of a double chest, the largest container a shop can use */
const CHEST_SLOTS = 54;

/**
 * The stock at which a trade's sold items fill every slot of a double chest,
 * leaving no room for the payment
 * @param type - Item type sold, e.g. `ELYTRA`
 * @param amount - Items sold per trade
 * @returns Stock
 *
 * @example
 * fullChestStock('GOLDEN_CARROT', 64); // 54
 */
export function fullChestStock(type: string, amount: number): number {
    return Math.ceil(CHEST_SLOTS * getMaxStackSize(type) / amount);
}
