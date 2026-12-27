import { describe, expect, test } from 'vitest';

import { plainModel, type ReadJson, resolveItem } from './item-models.js';

/** The jar's files that the tests need, as the game has them */
const FILES: Readonly<Record<string, unknown>> = {
    'items/diamond.json': { model: { type: 'minecraft:model', model: 'minecraft:item/diamond' } },
    'models/item/diamond.json': { parent: 'minecraft:item/generated', textures: { layer0: 'minecraft:item/diamond' } },
    'models/item/generated.json': { parent: 'builtin/generated' },
    'items/potion.json': { model: { type: 'minecraft:model', model: 'minecraft:item/potion', tints: [{ type: 'minecraft:potion' }] } },
    'models/item/potion.json': { parent: 'minecraft:item/generated', textures: { layer0: 'minecraft:item/potion_overlay', layer1: 'minecraft:item/potion' } },
    'items/coal_ore.json': { model: { type: 'minecraft:model', model: 'minecraft:block/coal_ore' } },
    'models/block/coal_ore.json': { parent: 'minecraft:block/cube_all', textures: { all: 'minecraft:block/coal_ore' } },
    'models/block/cube_all.json': { parent: 'block/cube', textures: { particle: '#all', down: '#all', up: '#all', north: '#all', east: '#all', south: '#all', west: '#all' } },
    'models/block/cube.json': { parent: 'block/block' },
    'items/oak_log.json': { model: { type: 'minecraft:model', model: 'minecraft:block/oak_log' } },
    'models/block/oak_log.json': { parent: 'minecraft:block/cube_column', textures: { end: 'minecraft:block/oak_log_top', side: 'minecraft:block/oak_log' } },
    'models/block/cube_column.json': { parent: 'block/cube', textures: { up: '#end', down: '#end', north: '#side', east: '#side', south: '#side', west: '#side' } },
    'items/clock.json': { model: { type: 'minecraft:select', property: 'minecraft:context_dimension', cases: [], fallback: { type: 'minecraft:range_dispatch', property: 'minecraft:time', entries: [{ threshold: 0, model: { type: 'minecraft:model', model: 'minecraft:item/clock_00' } }] } } },
    'models/item/clock_00.json': { parent: 'minecraft:item/generated', textures: { layer0: 'minecraft:item/clock_00' } },
    'items/oak_stairs.json': { model: { type: 'minecraft:model', model: 'minecraft:block/oak_stairs' } },
    'models/block/oak_stairs.json': { parent: 'minecraft:block/stairs', textures: { side: 'minecraft:block/oak_planks' } },
    'items/dragon_egg.json': { model: { type: 'minecraft:model', model: 'minecraft:block/dragon_egg' } },
    'models/block/dragon_egg.json': { parent: 'block/block', textures: { all: 'block/dragon_egg', particle: 'block/dragon_egg' } },
    'items/copper_chest.json': { model: { type: 'minecraft:special', base: 'minecraft:item/copper_chest', model: { type: 'minecraft:chest' } } },
    'models/item/copper_chest.json': { textures: { particle: 'minecraft:block/copper_block' } },
    'items/trident.json': { model: { type: 'minecraft:select', property: 'minecraft:display_context', cases: [{ when: ['gui', 'ground'], model: { type: 'minecraft:model', model: 'minecraft:item/trident' } }], fallback: { type: 'minecraft:special', base: 'minecraft:item/trident_in_hand', model: { type: 'minecraft:trident' } } } },
    'models/item/trident.json': { parent: 'minecraft:item/generated', textures: { layer0: 'minecraft:item/trident' } },
    'items/empty_special.json': { model: { type: 'minecraft:special', base: 'minecraft:item/empty_special', model: { type: 'minecraft:chest' } } },
};

const read: ReadJson = path => FILES[path];

describe('resolveItem', () => {
    test('a flat item has its layers, bottom first', () => {
        expect(resolveItem('diamond', read)).toEqual({ layers: ['item/diamond'] });
        expect(resolveItem('potion', read)).toEqual({ layers: ['item/potion_overlay', 'item/potion'] });
    });

    test('a block is a cube of its top and two sides, through the parents\' #references', () => {
        expect(resolveItem('coal_ore', read)).toEqual({ cube: ['block/coal_ore', 'block/coal_ore', 'block/coal_ore'] });
        expect(resolveItem('oak_log', read)).toEqual({ cube: ['block/oak_log_top', 'block/oak_log', 'block/oak_log'] });
    });

    test('a choice of models draws its fallback', () => {
        expect(resolveItem('clock', read)).toEqual({ layers: ['item/clock_00'] });
    });

    test('non-cube blocks, special models with particle textures, and GUI display_context sprites resolve', () => {
        expect(resolveItem('oak_stairs', read)).toEqual({ cube: ['block/oak_planks', 'block/oak_planks', 'block/oak_planks'] });
        expect(resolveItem('dragon_egg', read)).toEqual({ cube: ['block/dragon_egg', 'block/dragon_egg', 'block/dragon_egg'] });
        expect(resolveItem('copper_chest', read)).toEqual({ cube: ['block/copper_block', 'block/copper_block', 'block/copper_block'] });
        expect(resolveItem('trident', read)).toEqual({ layers: ['item/trident'] });
        expect(resolveItem('empty_special', read)).toBeUndefined();
        expect(resolveItem('nothing', read)).toBeUndefined();
    });
});

describe('plainModel', () => {
    test('a condition draws its false side, a composite its first part', () => {
        expect(plainModel({ type: 'minecraft:condition', on_true: { type: 'minecraft:model', model: 'a' }, on_false: { type: 'minecraft:model', model: 'b' } })).toBe('b');
        expect(plainModel({ type: 'composite', models: [{ type: 'model', model: 'c' }] })).toBe('c');
        expect(plainModel('not a node')).toBeUndefined();
    });
});
