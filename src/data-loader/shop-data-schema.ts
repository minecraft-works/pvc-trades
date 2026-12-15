/**
 * The schema of the shop data feed. Only its processing (the shop data
 * worker, ADR-032) and the scripts validate it, so it stays out of the
 * initial chunk.
 *
 * @module data-loader/shop-data-schema
 */

import * as v from 'valibot';

/** An item of a trade; one without a name gets an empty one */
const ItemSchema = v.looseObject({
    type: v.string(),
    name: v.optional(v.string(), ''),
    amount: v.number()
});

const RecipeSchema = v.looseObject({
    resultItem: ItemSchema,
    item1: ItemSchema,
    item2: v.optional(ItemSchema),
    stock: v.number()
});

const ShopSchema = v.looseObject({
    shopName: v.optional(v.string()),
    shopOwner: v.optional(v.string()),
    location: v.string(),
    world: v.string(),
    recipes: v.array(RecipeSchema)
});

/** Schema for validating external shop data JSON */
export const ShopDataSchema = v.object({
    data: v.array(ShopSchema)
});
