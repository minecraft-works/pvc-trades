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
