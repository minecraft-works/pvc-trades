import { describe, expect, test } from 'vitest';

import type { PotionEffect } from '../contracts/collectables.js';
import type { Item } from '../types.js';
import { collectableGroupOf } from './collectable-groups.js';

/**
 * The group of an item as the page reads it
 * @param type - Item type
 * @param name - Its name
 * @param lore - Its lore
 * @param effects - Custom potion effects
 * @returns The group's id
 */
function groupOf(type: string, name: string, lore: readonly string[] = [], effects?: readonly PotionEffect[]): string {
    const item: Item = { type, name, amount: 1, lore: [...lore] };
    return collectableGroupOf({ item, name, lore, effects });
}

describe('collectableGroupOf', () => {
    test('the GCU Union\'s event collectibles are one group, whatever the item is, and so is its coin', () => {
        expect(groupOf('CLOCK', 'GCU Events Collectibles: 17', ['Clock used as a timer at GCU\'s quiz'])).toBe('gcu');
        expect(groupOf('WOODEN_SWORD', 'GCU Events Collectible: 12', ['Sword used at November\'s Capture the Flag event'])).toBe('gcu');
        expect(groupOf('MAGMA_CREAM', 'GCU Coin', ['Obtained by participating in a GCU event'])).toBe('gcu');
        expect(groupOf('SKELETON_SKULL', 'GCU Events Collectible: 25', ['A skull found in the GCU Hunger Games'])).toBe('gcu');
        // A word that only contains the letters is not the union
        expect(groupOf('PAPER', 'Gcus', ['no union'])).toBe('other');
    });

    test('what is read by name and lore: playtime and AFK, vouchers, rewards, cosmetics and tags', () => {
        expect(groupOf('BOOK', 'Inactivity Certificate', ['given every 4 Hours of AFK time'])).toBe('playtime');
        expect(groupOf('BOOK', 'Playtime Certificate', ['given every 8 Hours of Playtime'])).toBe('playtime');
        expect(groupOf('BOOK', 'Gift Card 10€', ['redeemable only at the PVC official store'])).toBe('vouchers');
        expect(groupOf('SUNFLOWER', 'Event Coin', ['A special reward for special event winners! Redeem at (-180, 100, 0)'])).toBe('vouchers');
        expect(groupOf('PAPER', 'Silver', ['Get the cool [S] tag'])).toBe('vouchers');
        expect(groupOf('LIME_WOOL', 'Admin region protection', ['Ask an owner via discord ticket'])).toBe('vouchers');
        // "Tags:" of a player head is a list of tags, not a tag to get
        expect(groupOf('PLAYER_HEAD', 'McDonalds Cat', ['Category: animals', 'Tags: headphones, cat'])).toBe('rarities');
    });

    test('coins and currency: the communities\' apart from the server\'s, one a lens does not know by its lore', () => {
        expect(groupOf('END_CRYSTAL', 'BB Coin', ['BareBones Coin strips currency down'])).toBe('community');
        expect(groupOf('END_CRYSTAL', '67 coin', ['BareBones Coin strips currency down'])).toBe('community');
        expect(groupOf('EMERALD', 'Hyper-Emerald', ['Currency issued by the server'])).toBe('currency');
        expect(groupOf('PAPER', 'This paper is worth 18 Emeralds', ['Convert to Emeralds at the bank'])).toBe('currency');
    });

    test('by the item when the text says nothing: claim blocks, armor, tools, mob eggs, rarities', () => {
        expect(groupOf('COAL_ORE', 'Standard Protection Block', ['Will protect 32x32 blocks.'])).toBe('claims');
        expect(groupOf('NETHERITE_HELMET', 'Revenge', ['Battles fought, shadows cast'])).toBe('wearables');
        expect(groupOf('ELYTRA', 'Angel Wings', ['Will the angels really carry you'])).toBe('wearables');
        expect(groupOf('NETHERITE_SWORD', 'Justice', ['Rats and roaches live by competition'])).toBe('tools');
        expect(groupOf('TRIDENT', 'Neptune')).toBe('tools');
        expect(groupOf('COW_SPAWN_EGG', 'Vacca', ['[UNLOCKED]'])).toBe('eggs');
        expect(groupOf('DRAGON_EGG', 'Dragon egg')).toBe('rarities');
        expect(groupOf('TOTEM_OF_UNDYING', 'Totem Of Null', ['Null...'])).toBe('rarities');
    });

    test('renamed and glinting with no lore is a curiosity; any other with lore is in Other', () => {
        expect(groupOf('CARROT', 'Holziretto')).toBe('curiosities');
        expect(groupOf('BEDROCK', 'Coming soon...')).toBe('curiosities');
        expect(groupOf('BROWN_DYE', 'Nerchius Poop', ['Pray to our only lord Nerchius Brizius'])).toBe('other');
    });

    test('potions with custom effects go in Vote Potions, even when a random name has a voucher or coin word', () => {
        const effects: readonly PotionEffect[] = [{ id: 'minecraft:instant_damage', amplifier: 2, duration: 220 }];
        expect(groupOf('LINGERING_POTION', 'Dose of Rotten Cats', [], effects)).toBe('potions');
        expect(groupOf('SPLASH_POTION', 'Juice of Silver Coin', [], effects)).toBe('potions');
        expect(groupOf('POTION', 'Blend of Bright Teeth', [], effects)).toBe('potions');
        // A potion without custom effects is not a vote potion
        expect(groupOf('POTION', 'Berry Juice', [], [])).toBe('curiosities');
    });
});
