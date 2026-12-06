/**
 * Unit tests for search/enchant-match.ts, with enchantments as they come in the shop data
 */

import { describe, expect, test } from 'vitest';

import { describeEnchantments } from '../enchantments.js';
import { createEnchantmentMatcher } from './enchant-match.js';

const item = (type: string, text: string, enchant: Readonly<Record<string, number>>): { enchantments: ReturnType<typeof describeEnchantments>; text: string } => ({
    text,
    enchantments: describeEnchantments([{ type, enchant, name: '', amount: 1 }]),
});

const ELYTRA = item('ELYTRA', 'elytra', { 'minecraft:mending': 1, 'minecraft:unbreaking': 3 });
const PICKAXE = item('DIAMOND_PICKAXE', 'diamond pickaxe', { 'minecraft:efficiency': 5, 'minecraft:mending': 1, 'minecraft:silk_touch': 1, 'minecraft:unbreaking': 3 });
const SWORD_1 = item('IRON_SWORD', 'iron sword', { 'minecraft:sharpness': 1, 'minecraft:unbreaking': 1 });
const SWORD_10 = item('NETHERITE_SWORD', 'netherite sword', { 'minecraft:sharpness': 10, 'minecraft:unbreaking': 3 });
const CHESTPLATE = item('DIAMOND_CHESTPLATE', 'diamond chestplate', { 'minecraft:mending': 1, 'minecraft:protection': 4, 'minecraft:unbreaking': 3 });
const BOOTS = item('DIAMOND_BOOTS', 'diamond boots', {
    'minecraft:depth_strider': 4, 'minecraft:feather_falling': 4, 'minecraft:mending': 1, 'minecraft:protection': 5, 'minecraft:unbreaking': 3,
});
const WINGS = item('ELYTRA', 'elytra ◆ ✦ barebones wings ✦ ◆', {
    'minecraft:blast_protection': 3, 'minecraft:fire_protection': 3, 'minecraft:mending': 3,
    'minecraft:projectile_protection': 3, 'minecraft:protection': 3, 'minecraft:unbreaking': 5,
});

const find = (query: string, target: ReturnType<typeof item>): readonly string[] | undefined =>
    createEnchantmentMatcher(query)(target.enchantments, target.text);

describe('createEnchantmentMatcher', () => {
    test('a name finds every enchantment it is part of, at any level', () => {
        expect(find('mending', WINGS)).toEqual(['mending']);
        expect(find('unb', ELYTRA)).toEqual(['unbreaking']);
        expect(find('protection', WINGS)).toEqual(['blast_protection', 'fire_protection', 'projectile_protection', 'protection']);
        expect(find('fire prot', WINGS)).toEqual(['fire_protection']);
        expect(find('silktouch', PICKAXE)).toEqual(['silk_touch']);
    });

    test('a level in digits or Roman numerals must be the exact level', () => {
        expect(find('unbreaking 3', ELYTRA)).toEqual(['unbreaking']);
        expect(find('unbreaking iii', ELYTRA)).toEqual(['unbreaking']);
        expect(find('unb 3', ELYTRA)).toEqual(['unbreaking']);
        expect(find('unbreaking i', SWORD_1)).toEqual(['unbreaking']);
        expect(find('unbreaking i', ELYTRA)).toBeUndefined();
        expect(find('unbreaking i', WINGS)).toBeUndefined();
        expect(find('protection ii', CHESTPLATE)).toBeUndefined();
        expect(find('protection ii', WINGS)).toBeUndefined();
        expect(find('sharpness 1', SWORD_1)).toEqual(['sharpness']);
        expect(find('sharpness 1', SWORD_10)).toBeUndefined();
        expect(find('sharpness 10', SWORD_10)).toEqual(['sharpness']);
        expect(find('sharpness x', SWORD_10)).toEqual(['sharpness']);
    });

    test('the level belongs to the enchantment named right before it, not to another one', () => {
        // Mending is level 1, Efficiency V
        expect(find('efficiency 1', PICKAXE)).toBeUndefined();
        expect(find('efficiency v', PICKAXE)).toEqual(['efficiency']);
        // Unbreaking V; the protections are level 3
        expect(find('unbreaking 3', WINGS)).toBeUndefined();
        // Protection V; Depth Strider and Feather Falling are level 4
        expect(find('protection 4', BOOTS)).toBeUndefined();
        expect(find('protection 4', CHESTPLATE)).toEqual(['protection']);
    });

    test('a level names only the enchantments whose name starts with the words before it', () => {
        expect(find('protection 3', WINGS)).toEqual(['protection']);
        expect(find('fire protection 3', WINGS)).toEqual(['fire_protection']);
        expect(find('fire protection 4', CHESTPLATE)).toBeUndefined();
    });

    test('other words must be part of the item text', () => {
        expect(find('elytra mending', ELYTRA)).toEqual(['mending']);
        expect(find('mending elytra', ELYTRA)).toEqual(['mending']);
        expect(find('diamond boots protection 5 unbreaking iii', BOOTS)).toEqual(['protection', 'unbreaking']);
        expect(find('diamond mending', ELYTRA)).toBeUndefined();
        expect(find('diamond pickaxe', PICKAXE)).toEqual([]);
    });
});
