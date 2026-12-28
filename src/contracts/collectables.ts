/**
 * Collectables the game mod sees (ADR-057 section 6, docs/sync-protocol.md
 * "What the mod does"): the server's own items in the player's inventory,
 * chests and trade windows, in item frames and item displays, and the rare
 * blocks placed in the world (a dragon egg on its pedestal), which the
 * mod reports to the sync Worker (`POST /collectables`); the history Worker
 * lists the published ones (`GET /collectables`) for the Collectables page.
 * What makes an item the server's lives in `server-items.ts` (zero
 * dependencies, so the initial bundle stays free of Valibot). A contract
 * (ADR-051).
 *
 * @module contracts/collectables
 */

import * as v from 'valibot';

import { SYNC_LIMITS } from './limits.js';
import { BlockXZ, BlockY, Integer, Name128, WORLD_IDS } from './primitives.js';

/** An item type as the shop feed writes it */
const ItemTypeSchema = v.pipe(v.string(), v.regex(/^[A-Z\d_]{1,64}$/u));

/** An enchantment's id with its namespace, as the shop feed writes it */
const EnchantmentIdSchema = v.pipe(v.string(), v.regex(/^[a-z\d_.-]+:[a-z\d_./-]{1,64}$/u));

/** A custom potion effect as the mod reads it from `potion_contents.custom_effects` */
const PotionEffectSchema = v.object({
    id: EnchantmentIdSchema,
    amplifier: v.pipe(Integer, v.minValue(0), v.maxValue(255)),
    duration: v.pipe(Integer, v.minValue(-1), v.maxValue(72_000_000)),
});

/** An item as the mod saw it: what the shop feed would say of it */
const CollectableItemSchema = v.object({
    type: ItemTypeSchema,
    /** Its custom name as plain text; empty for none */
    name: v.optional(Name128, ''),
    /** Its lore, a line each, with the game's `§` colour codes */
    lore: v.optional(v.pipe(
        v.array(v.pipe(v.string(), v.maxLength(SYNC_LIMITS.MAX_LORE_LINE_CHARS))),
        v.maxLength(SYNC_LIMITS.MAX_LORE_LINES),
    ), []),
    /** Its enchantments (an enchanted book's stored ones), by id with namespace */
    enchant: v.optional(v.record(EnchantmentIdSchema, v.pipe(Integer, v.minValue(1), v.maxValue(255))), {}),
    /** Custom potion effects (vote potions and other server potions); empty for none */
    effects: v.optional(v.pipe(v.array(PotionEffectSchema), v.maxLength(SYNC_LIMITS.MAX_EFFECTS)), []),
    /** Potion liquid RGB colour (0x000000–0xFFFFFF), from `potion_contents` */
    color: v.optional(v.pipe(Integer, v.minValue(0), v.maxValue(0xFF_FF_FF))),
});

/** A block in a world: where an item frame or item display is, or a rare block is placed */
const PlaceSchema = v.object({ x: BlockXZ, y: BlockY, z: BlockXZ, world: v.picklist(WORLD_IDS) });

/**
 * Body of `POST /collectables`: the server's items the mod saw. An item in
 * an item frame or item display, or a rare block placed in the world (its
 * type, no name, lore or enchantments), says where (`seen`); one in the
 * player's inventory, a chest or a trade window never does
 */
export const CollectablesReportSchema = v.object({
    items: v.pipe(
        v.array(v.object({ ...CollectableItemSchema.entries, seen: v.optional(PlaceSchema) })),
        v.minLength(1),
        v.maxLength(SYNC_LIMITS.MAX_COLLECTABLES_PER_REPORT),
    ),
});

export type CollectablesReport = v.InferOutput<typeof CollectablesReportSchema>;

/** A reported item, with where it was seen when it hangs */
export type ReportedCollectable = CollectablesReport['items'][number];

/** The version of `GET /collectables`' document */
export const COLLECTABLES_VERSION = 1;

/**
 * Answer of `GET /collectables`: the published collectables the mod saw,
 * each with the item frames, displays and placed blocks it was seen at (newest first)
 */
export const CollectablesIndexSchema = v.object({
    v: v.literal(COLLECTABLES_VERSION),
    items: v.array(v.object({
        ...CollectableItemSchema.entries,
        /** When it was first and last seen, ms since the epoch */
        first: Integer,
        last: Integer,
        places: v.optional(v.array(PlaceSchema), []),
    })),
});

export type CollectablesIndex = v.InferOutput<typeof CollectablesIndexSchema>;

/** A collectable of {@link CollectablesIndex} */
export type SeenCollectable = CollectablesIndex['items'][number];

/**
 * Read `GET /collectables`
 * @param data - The parsed JSON
 * @returns The index, or undefined when it isn't one
 */
export function parseCollectablesIndex(data: unknown): Readonly<CollectablesIndex> | undefined {
    const parsed = v.safeParse(CollectablesIndexSchema, data);
    return parsed.success ? parsed.output : undefined;
}
