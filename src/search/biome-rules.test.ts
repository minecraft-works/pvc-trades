import { describe, expect, test } from 'vitest';

import { BIOME_RULES } from './biome-rules.js';

const rules = Object.entries(BIOME_RULES);

describe('BIOME_RULES', () => {
    test('names items by their Minecraft ID, without the namespace', () => {
        const ids = rules.flatMap(([, rule]) => rule.ids);
        expect(ids.filter(id => !/^[a-z0-9_]+$/.test(id))).toEqual([]);
        const suffixes = rules.flatMap(([, rule]) => rule.suffixes ?? []);
        expect(suffixes.length).toBeGreaterThan(0);
        expect(suffixes.filter(suffix => !/^_[a-z_]+$/.test(suffix))).toEqual([]);
    });

    test('lists each item once per biome', () => {
        const repeated = rules.flatMap(([biome, rule]) => rule.ids.filter((id, index) => rule.ids.indexOf(id) !== index).map(id => `${biome}: ${id}`));
        expect(repeated).toEqual([]);
    });

    test('a tree counts what it drops, not what is made from it', () => {
        expect(BIOME_RULES['cherry_grove']?.ids).toEqual(expect.arrayContaining(['cherry_log', 'cherry_wood', 'cherry_leaves', 'cherry_sapling']));
        expect(rules.flatMap(([, rule]) => rule.ids).filter(id => id.endsWith('_planks') || id.startsWith('stripped_'))).toEqual([]);
    });

    test('a nether forest counts its fungus, stems and roots', () => {
        expect(BIOME_RULES['warped_forest']?.ids).toEqual(expect.arrayContaining(['warped_stem', 'warped_hyphae', 'warped_nylium', 'warped_fungus', 'warped_roots']));
    });

    test('a structure of one biome counts for it, with its pottery sherds', () => {
        expect(BIOME_RULES['desert']?.ids).toEqual(expect.arrayContaining(['dune_armor_trim_smithing_template', 'archer_pottery_sherd', 'brewer_pottery_sherd']));
        expect(BIOME_RULES['warm_ocean']?.ids).toEqual(expect.arrayContaining(['angler_pottery_sherd', 'sea_pickle']));
    });
});
