/**
 * Unit tests for enchantments.ts
 */

import { describe, expect, test } from 'vitest';

import { describeEnchantments, getEnchantmentLabel, getEnchantmentName } from './enchantments.js';
import type { Item } from './types.js';

const ELYTRA: Item = { type: 'ELYTRA', name: '', amount: 1, enchant: { 'minecraft:unbreaking': 3, 'minecraft:mending': 1 } };

const gear = (type: string, enchant: Readonly<Record<string, number>>): Item => ({ type, enchant, name: '', amount: 1 });
const labels = (item: Item): readonly string[] => describeEnchantments([item]).map(enchantment => enchantment.label);

describe('describeEnchantments', () => {
    test('labels the enchantments of gear, without the namespace and sorted', () => {
        expect(describeEnchantments([ELYTRA])).toEqual([
            { id: 'mending', level: 1, label: 'Mending', short: 'Mending', searchName: 'mending' },
            { id: 'unbreaking', level: 3, label: 'Unbreaking III', short: 'Unb III', searchName: 'unbreaking' },
        ]);
    });

    test('leaves out the glint of custom items that cannot be enchanted', () => {
        expect(describeEnchantments([{ type: 'END_CRYSTAL', name: 'BB Coin', amount: 1, enchant: { 'minecraft:loyalty': 10 } }])).toEqual([]);
        expect(describeEnchantments([{ type: 'BOOK', name: 'Playtime Certificate', amount: 1, enchant: { 'minecraft:efficiency': 1 } }])).toEqual([]);
        expect(describeEnchantments([{ type: 'COAL_ORE', name: 'Standard Protection Block', amount: 1, enchant: { 'minecraft:lure': 1 } }])).toEqual([]);
    });

    test('knows enchantable types by their suffix or name, with or without namespace', () => {
        for (const type of ['DIAMOND_PICKAXE', 'NETHERITE_BOOTS', 'TURTLE_HELMET', 'CARROT_ON_A_STICK', 'BOW', 'minecraft:trident', 'ENCHANTED_BOOK']) {
            expect(labels(gear(type, { unbreaking: 1 })), type).toEqual(['Unbreaking I']);
        }
        expect(labels(gear('BOWL', { unbreaking: 1 }))).toEqual([]);
    });

    test('skips levels that are not positive whole numbers', () => {
        const odd = { type: 'IRON_SWORD', name: '', amount: 1, enchant: { sharpness: 0, smite: 1.5, looting: '3' } } as unknown as Item;
        expect(describeEnchantments([odd])).toEqual([]);
        expect(describeEnchantments([{ type: 'IRON_SWORD', name: '', amount: 1 }, undefined])).toEqual([]);
    });

    test('shows no numeral for a single-level enchantment, unless its level is above I', () => {
        expect(labels(gear('DIAMOND_PICKAXE', { silk_touch: 1, sharpness: 1 }))).toEqual(['Sharpness I', 'Silk Touch']);
        expect(labels(gear('ELYTRA', { mending: 3 }))).toEqual(['Mending III']);
    });

    test('writes levels above X in digits', () => {
        expect(describeEnchantments([gear('DIAMOND_PICKAXE', { efficiency: 255 })])).toEqual([
            { id: 'efficiency', level: 255, label: 'Efficiency 255', short: 'Eff 255', searchName: 'efficiency' },
        ]);
        expect(labels(gear('DIAMOND_PICKAXE', { efficiency: 10 }))).toEqual(['Efficiency X']);
    });

    test('lists the enchantments of several items in turn', () => {
        const sword = gear('DIAMOND_SWORD', { 'minecraft:vanishing_curse': 1 });
        expect(describeEnchantments([sword, ELYTRA]).map(enchantment => enchantment.short)).toEqual(['Curse of Vanishing', 'Mending', 'Unb III']);
    });
});

describe('getEnchantmentLabel', () => {
    test('writes any enchantment like the game, with or without namespace', () => {
        expect(getEnchantmentLabel('minecraft:fire_aspect', 2)).toBe('Fire Aspect II');
        expect(getEnchantmentLabel('minecraft:loyalty', 10)).toBe('Loyalty X');
        expect(getEnchantmentLabel('minecraft:infinity', 69)).toBe('Infinity 69');
        expect(getEnchantmentLabel('silk_touch', 1, 'short')).toBe('Silk');
    });

    test('gives a search name without spaces', () => {
        expect(describeEnchantments([gear('DIAMOND_BOOTS', { 'minecraft:fire_protection': 4 })])[0]?.searchName).toBe('fireprotection');
    });
});

describe('getEnchantmentName', () => {
    test.each([
        ['unbreaking', 'Unbreaking'],
        ['fire_aspect', 'Fire Aspect'],
        ['bane_of_arthropods', 'Bane of Arthropods'],
        ['luck_of_the_sea', 'Luck of the Sea'],
        ['vanishing_curse', 'Curse of Vanishing'],
        ['binding_curse', 'Curse of Binding'],
    ])('%s is called %s', (id, name) => {
        expect(getEnchantmentName(id)).toBe(name);
    });
});
