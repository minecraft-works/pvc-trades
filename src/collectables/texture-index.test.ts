import { describe, expect, test } from 'vitest';

import { glintTexture, itemIcon, parseTextureIndex, type TextureIndex } from './texture-index.js';

const INDEX = {
    v: 1,
    version: '26.2',
    jar: 'https://piston-data.mojang.com/v1/objects/abc/client.jar',
    mirror: 'https://assets.mcasset.cloud/26.2/assets/minecraft/textures/',
    textures: [['item/brown_dye', 100, 207, 8], ['block/coal_ore', 300, 400, 8], ['misc/enchanted_glint_item', 900, 12_045, 8], ['block/oak_log_top', 50, 60, 0], ['block/oak_log', 70, 80, 0]],
    glint: 2,
    items: { brown_dye: { l: [0] }, coal_ore: { c: [1, 1, 1] }, oak_log: { c: [3, 4, 4] }, broken: { l: [99] } },
};

function index(): TextureIndex {
    const parsed = parseTextureIndex(INDEX);
    if (!parsed) { throw new Error('the test index is invalid'); }
    return parsed;
}

describe('itemIcon', () => {
    test('an item is drawn with the game\'s texture, from the jar or its copy, whatever its name', () => {
        expect(itemIcon(index(), 'BROWN_DYE')).toEqual({
            kind: 'flat',
            layers: [{ path: 'item/brown_dye', offset: 100, size: 207, method: 8, mirror: 'https://assets.mcasset.cloud/26.2/assets/minecraft/textures/item/brown_dye.png' }],
        });
    });

    test('a block is a cube of its top and sides', () => {
        const icon = itemIcon(index(), 'OAK_LOG');
        expect(icon?.kind === 'cube' && icon.faces.map(face => face.path)).toEqual(['block/oak_log_top', 'block/oak_log', 'block/oak_log']);
        expect(itemIcon(index(), 'COAL_ORE')).toMatchObject({ kind: 'cube' });
    });

    test('an item the index lacks, or whose texture it lacks, has no icon', () => {
        expect(itemIcon(index(), 'CHEST')).toBeUndefined();
        expect(itemIcon(index(), 'BROKEN')).toBeUndefined();
    });
});

describe('the index', () => {
    test('the glint comes from the jar', () => {
        expect(glintTexture(index())).toMatchObject({ path: 'misc/enchanted_glint_item' });
        expect(glintTexture({ ...index(), glint: undefined })).toBeUndefined();
    });

    test('something else is no index', () => {
        expect(parseTextureIndex({ ...INDEX, v: 2 })).toBeUndefined();
        expect(parseTextureIndex('nope')).toBeUndefined();
    });
});
