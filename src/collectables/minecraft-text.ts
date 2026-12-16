/**
 * Minecraft's formatted text (ADR-057): the `§` codes in names and lore of
 * the shop data ("§5Pray to our only lord N§5§ke§5rchius"), as runs of text
 * with one style each, so the page can draw them in the game's colours. Pure.
 *
 * @module collectables/minecraft-text
 */

/** A run of text in one style; a colour is `#RRGGBB` */
export interface TextStyle {
    readonly text: string;
    readonly color?: string | undefined;
    readonly bold?: boolean | undefined;
    readonly italic?: boolean | undefined;
    readonly underlined?: boolean | undefined;
    readonly strikethrough?: boolean | undefined;
    readonly obfuscated?: boolean | undefined;
}

/** The style part of a run */
type Style = Readonly<Omit<TextStyle, 'text'>>;

/** The style flags the `§` codes set */
const FLAGS = ['bold', 'italic', 'underlined', 'strikethrough', 'obfuscated'] as const;

/** The game's 16 colours (Java Edition), by code */
const COLORS: readonly (readonly [code: string, name: string, hex: string])[] = [
    ['0', 'black', '#000000'], ['1', 'dark_blue', '#0000AA'], ['2', 'dark_green', '#00AA00'], ['3', 'dark_aqua', '#00AAAA'],
    ['4', 'dark_red', '#AA0000'], ['5', 'dark_purple', '#AA00AA'], ['6', 'gold', '#FFAA00'], ['7', 'gray', '#AAAAAA'],
    ['8', 'dark_gray', '#555555'], ['9', 'blue', '#5555FF'], ['a', 'green', '#55FF55'], ['b', 'aqua', '#55FFFF'],
    ['c', 'red', '#FF5555'], ['d', 'light_purple', '#FF55FF'], ['e', 'yellow', '#FFFF55'], ['f', 'white', '#FFFFFF'],
];

/** The style codes after `§` */
const STYLE_CODES: Readonly<Record<string, (typeof FLAGS)[number]>> = { k: 'obfuscated', l: 'bold', m: 'strikethrough', n: 'underlined', o: 'italic' };

/** Lore without colour codes of its own is purple and italic in the game */
export const LORE_STYLE: Style = { color: '#AA00AA', italic: true };

/** Spigot's hex colour: `§x` then six `§` digit pairs */
const HEX_COLOR: Readonly<RegExp> = /^§x(?<digits>(?:§[\da-f]){6})/i;

/**
 * Whether two styles look the same
 * @param a - One
 * @param b - The other
 * @returns True when every part is equal
 */
function sameStyle(a: Style, b: Style): boolean {
    return a.color === b.color && FLAGS.every(flag => Boolean(a[flag]) === Boolean(b[flag]));
}

/**
 * Runs without empty ones, the neighbours that look the same joined
 * @param runs - Runs in order
 * @returns Them, joined
 */
function joinRuns(runs: readonly TextStyle[]): readonly TextStyle[] {
    const joined: TextStyle[] = [];
    for (const run of runs) {
        const last = joined.at(-1);
        if (run.text === '') { continue; }
        if (last && sameStyle(last, run)) {
            joined[joined.length - 1] = { ...last, text: last.text + run.text };
        } else {
            joined.push(run);
        }
    }
    return joined;
}

/**
 * The style after one code: a colour or `§r` starts afresh, a style code adds to it
 * @param style - The style so far
 * @param code - The character after `§`
 * @param base - The style text starts with (and `§r` returns to)
 * @returns The new style
 */
function applyCode(style: Style, code: string, base: Style): Style {
    const lower = code.toLowerCase();
    const color = COLORS.find(([colorCode]) => colorCode === lower);
    // A colour resets the styles, as in the game
    if (color) { return { color: color[2] }; }
    if (lower === 'r') { return base; }
    const flag = STYLE_CODES[lower];
    return flag ? { ...style, [flag]: true } : style;
}

/**
 * Text with `§` codes as runs of one style each
 * @param text - A name or lore line as the shop data has it
 * @param base - The style it starts with ({@link LORE_STYLE} for lore)
 * @returns Its runs; an unknown code is dropped, a lone `§` at the end too
 *
 * @example
 * parseFormatted('§6§lNerchius §e§nPoop')
 * // [{ text: 'Nerchius ', color: '#FFAA00', bold: true }, { text: 'Poop', color: '#FFFF55', underlined: true }]
 */
export function parseFormatted(text: string, base: Style = {}): readonly TextStyle[] {
    const runs: TextStyle[] = [];
    let style = base;
    let at = 0;
    while (at < text.length) {
        const next = text.indexOf('§', at);
        const end = next === -1 ? text.length : next;
        runs.push({ text: text.slice(at, end), ...style });
        const hex = next === -1 ? undefined : HEX_COLOR.exec(text.slice(next))?.groups?.['digits'];
        const code = next === -1 ? undefined : text[next + 1];
        if (hex) {
            style = { color: `#${hex.replaceAll('§', '').toUpperCase()}` };
        } else if (code !== undefined) {
            style = applyCode(style, code, base);
        }
        at = hex ? next + 2 + hex.length : end + 2;
    }
    return joinRuns(runs);
}

/**
 * The text of runs, without their style
 * @param runs - The runs
 * @returns Their text, joined
 */
export function plainText(runs: readonly TextStyle[]): string {
    return runs.map(run => run.text).join('');
}
