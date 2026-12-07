/**
 * Text and order shared by the field menu's sections (field-menu.ts,
 * biome-menu.ts, shop-menu.ts).
 *
 * @module quick-search/menu-format
 */

/**
 * A count with its word, plural unless it is one
 * @param count - How many
 * @param word - Singular word
 * @returns E.g. "1 trade", "1,024 trades"
 */
export function plural(count: number, word: string): string {
    return `${count.toLocaleString()} ${word}${count === 1 ? '' : 's'}`;
}

/**
 * Categories and biomes in the menu are listed by name, so a long grid is easy to scan
 * @param a - First option
 * @param a.label - Its name
 * @param b - Second option
 * @param b.label - Its name
 * @returns Negative when a comes first
 */
export function byLabel(a: { readonly label: string }, b: { readonly label: string }): number {
    return a.label.localeCompare(b.label);
}
