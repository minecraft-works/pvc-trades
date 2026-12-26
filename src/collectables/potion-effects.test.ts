import { describe, expect, test } from 'vitest';

import { formatEffectName, formatPotionEffect } from './potion-effects.js';

describe('formatEffectName', () => {
    test('strips namespace and title-cases words', () => {
        expect(formatEffectName('minecraft:instant_damage')).toBe('Instant Damage');
        expect(formatEffectName('minecraft:haste')).toBe('Haste');
        expect(formatEffectName('jump_boost')).toBe('Jump Boost');
    });
});

describe('formatPotionEffect', () => {
    test('formats level I without a numeral, II-X as Roman numerals, and higher levels as numbers', () => {
        expect(formatPotionEffect({ id: 'minecraft:haste', amplifier: 0, duration: 60 })).toBe('Haste (00:03)');
        expect(formatPotionEffect({ id: 'minecraft:instant_damage', amplifier: 2, duration: 220 })).toBe('Instant Damage III (00:11)');
        expect(formatPotionEffect({ id: 'minecraft:nausea', amplifier: 4, duration: 200 })).toBe('Nausea V (00:10)');
        expect(formatPotionEffect({ id: 'minecraft:jump_boost', amplifier: 252, duration: 80 })).toBe('Jump Boost 253 (00:04)');
    });

    test('formats infinite and instant durations', () => {
        expect(formatPotionEffect({ id: 'minecraft:speed', amplifier: 1, duration: -1 })).toBe('Speed II (\u221E)');
        expect(formatPotionEffect({ id: 'minecraft:instant_health', amplifier: 1, duration: 1 })).toBe('Instant Health II');
        expect(formatPotionEffect({ id: 'minecraft:regeneration', amplifier: 0, duration: 1800 })).toBe('Regeneration (01:30)');
    });
});
