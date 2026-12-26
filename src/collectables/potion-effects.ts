/**
 * Formatting custom potion effects (`potion_contents.custom_effects`, e.g.
 * vote potions) for the Collectables view. Pure.
 *
 * @module collectables/potion-effects
 */

import type { PotionEffect } from '../contracts/collectables.js';

/** Roman numerals for potion levels II–X (amplifiers 1–9) */
const ROMAN: readonly string[] = ['', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

/** Ticks per second in Minecraft */
const TICKS_PER_SECOND = 20;

/** Minecraft's status effect particle colours (RGB), used to tint potions when no explicit custom colour was sent */
const EFFECT_COLORS: Readonly<Record<string, number>> = {
    speed: 0x33_EB_FF, slowness: 0x8B_AF_E0, haste: 0xD9_C0_43, mining_fatigue: 0x4A_42_17,
    strength: 0xFF_C7_00, instant_health: 0xF8_24_23, instant_damage: 0xA9_65_6A, jump_boost: 0xFD_FF_84,
    nausea: 0x55_1D_4A, regeneration: 0xCD_5C_AB, resistance: 0x91_46_F0, fire_resistance: 0xFF_99_00,
    water_breathing: 0x98_DA_C0, invisibility: 0xF6_F6_F6, blindness: 0x1F_1F_23, night_vision: 0xC2_FF_66,
    hunger: 0x58_76_53, weakness: 0x48_4D_48, poison: 0x87_A3_63, wither: 0x73_61_56,
    health_boost: 0xF8_7D_23, absorption: 0x25_52_A5, saturation: 0xF8_24_23, glowing: 0x94_A0_61,
    levitation: 0xCE_FF_FF, luck: 0x59_C1_06, unluck: 0xC0_A4_4D, slow_falling: 0xF3_CF_B9,
    conduit_power: 0x1D_C2_D1, dolphins_grace: 0x88_A3_BE, bad_omen: 0x0B_61_38, hero_of_the_village: 0x44_FF_44,
    darkness: 0x29_27_21, trial_omen: 0x16_A6_A6, raid_omen: 0xDE_40_58, wind_charged: 0xBD_C9_FF,
    weaving: 0x78_69_5A, oozing: 0x99_FF_A3, infested: 0x8C_9B_8C,
};

/**
 * Format a 24-bit RGB integer as a CSS hex colour
 * @param rgb - 0x000000..0xFFFFFF
 * @returns e.g. `#28b888`
 */
function hexColor(rgb: number): string {
    return `#${(rgb & 0xFF_FF_FF).toString(16).padStart(6, '0')}`;
}

/**
 * Potion liquid CSS tint: the explicit in-game colour when reported, else the
 * vanilla weighted average of the potion's custom effects
 * @param effects - The potion's custom effects
 * @param color - Explicit 24-bit RGB colour from `potion_contents`, if reported
 * @returns CSS `#rrggbb` tint, or undefined when there is nothing to tint with
 */
export function potionTint(effects: readonly PotionEffect[], color?: number): string | undefined {
    if (color !== undefined) { return hexColor(color); }
    for (let index = 0, r = 0, g = 0, b = 0, weight = 0; index <= effects.length; index += 1) {
        const effect = effects[index];
        if (!effect) {
            return weight === 0
                ? undefined
                : hexColor((Math.round(r / weight) << 16) | (Math.round(g / weight) << 8) | Math.round(b / weight));
        }
        const rgb = EFFECT_COLORS[effect.id.replace(/^[^:]+:/u, '')];
        if (rgb === undefined) { continue; }
        const factor = effect.amplifier + 1;
        r += ((rgb >> 16) & 0xFF) * factor;
        g += ((rgb >> 8) & 0xFF) * factor;
        b += (rgb & 0xFF) * factor;
        weight += factor;
    }
    return undefined;
}

/**
 * Effect name in words (`minecraft:jump_boost` → `Jump Boost`)
 * @param id - Namespaced effect id
 * @returns Readable name
 */
export function formatEffectName(id: string): string {
    return id
        .replace(/^[^:]+:/u, '')
        .split('_')
        .filter(Boolean)
        .map(word => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
}

/**
 * Potion duration in `MM:SS`, `∞` for infinite, or empty for instant (≤ 1 tick)
 * @param ticks - Duration in ticks
 * @returns Formatted duration, or empty string
 */
function formatDuration(ticks: number): string {
    if (ticks < 0) { return '\u221E'; }
    if (ticks <= 1) { return ''; }
    const totalSeconds = Math.floor(ticks / TICKS_PER_SECOND);
    const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
    const seconds = String(totalSeconds % 60).padStart(2, '0');
    return `${minutes}:${seconds}`;
}

/**
 * One custom potion effect as the tooltip shows it (`Instant Damage III (00:11)`, `Jump Boost 253 (00:04)`)
 * @param effect - The effect
 * @returns Readable line
 */
export function formatPotionEffect(effect: PotionEffect): string {
    const name = formatEffectName(effect.id);
    const level = effect.amplifier === 0 ? '' : (ROMAN[effect.amplifier] ?? String(effect.amplifier + 1));
    const duration = formatDuration(effect.duration);
    const heading = level === '' ? name : `${name} ${level}`;
    return duration === '' ? heading : `${heading} (${duration})`;
}
