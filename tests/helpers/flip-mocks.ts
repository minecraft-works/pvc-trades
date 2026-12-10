/**
 * A flip as it reads in the live data (December 2026): Spring Cleaning sells
 * a shulker of 27 stacks of Emerald block named "Nestor's Emeralds" for 8
 * Diamond block, and Money Talks pays a Diamond for 16 Emerald block. Its
 * first step is long: "8 Diamond block → 1,728 Emerald block “Nestor's
 * Emeralds” at Spring Cleaning", for the card's naming and the Flips dialog's width.
 * Three banks trade Diamond for Emerald, so a Diamond is worth more than an
 * Emerald block and the flip counts its profit in Diamond block.
 */
export const NAMED_SHULKER_FLIP_DATA = {
    data: [
        {
            shopName: 'Spring Cleaning',
            shopOwner: 'nestor_kiwi',
            location: '-35.0, 72.0, 88.0',
            world: 'World',
            recipes: [{
                item1: { type: 'DIAMOND_BLOCK', name: '', enchant: {}, amount: 8 },
                resultItem: { type: 'LIME_SHULKER_BOX', name: 'Nestor\'s Emeralds', lore: Array.from({ length: 27 }, () => '- 64x EMERALD_BLOCK'), amount: 1 },
                stock: 1,
            }],
        },
        {
            shopName: 'Money Talks',
            shopOwner: 'bearishly',
            location: '-6393.0, 106.0, -2660.0',
            world: 'World',
            recipes: [{ item1: { type: 'EMERALD_BLOCK', name: '', enchant: {}, amount: 16 }, resultItem: { type: 'DIAMOND', name: '', enchant: {}, amount: 1 }, stock: 115 }],
        },
        ...[1, 2, 3].map(index => ({
            shopName: `Bank ${String(index)}`,
            shopOwner: `Banker ${String(index)}`,
            location: `${String(index * 300)}.0, 64.0, 0.0`,
            world: 'World',
            recipes: [
                { item1: { type: 'EMERALD', name: '', amount: 100 }, resultItem: { type: 'DIAMOND', name: '', amount: 1 }, stock: 10 },
                { item1: { type: 'DIAMOND', name: '', amount: 1 }, resultItem: { type: 'EMERALD', name: '', amount: 90 }, stock: 10 },
            ],
        })),
    ],
};
