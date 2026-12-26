/**
 * Pure file-name helper for downloading a map art picture from the viewer as a
 * PNG. Strips characters filesystems disallow and falls back to the picture's
 * hash when it has no usable name.
 *
 * @module map-art/map-art-download
 */

/** Longest stem before `.png` */
const MAX_STEM_LENGTH = 100;

/**
 * Strip leading and trailing dots and spaces
 * @param text - Text to trim
 * @param trimStart - Whether to strip leading dots and spaces too
 * @returns Trimmed text
 */
function trimDotsAndSpaces(text: string, trimStart: boolean): string {
    const chars = text.split('');
    const first = trimStart ? chars.findIndex(ch => ch !== '.' && ch !== ' ') : 0;
    if (first === -1) { return ''; }
    const last = chars.findLastIndex(ch => ch !== '.' && ch !== ' ');
    return last < first ? '' : text.slice(first, last + 1);
}

/**
 * File name for saving a map art picture as a PNG
 * @param picture - The picture's name and hash
 * @param picture.name - The picture's name (may be empty)
 * @param picture.hash - The picture's hash, used when the name is empty or unusable
 * @returns A safe `.png` file name
 */
export function downloadFilename(picture: Readonly<{ name: string; hash: string }>): string {
    const flattened = picture.name
        .replaceAll(/[<>:"/\\|?*\p{Cc}]+/gu, ' ')
        .replaceAll(/\s+/gu, ' ')
        .replace(/\.png$/iu, '');
    const cleaned = trimDotsAndSpaces(trimDotsAndSpaces(flattened, true).slice(0, MAX_STEM_LENGTH), false);
    if (cleaned !== '' && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/iu.test(cleaned)) {
        return `${cleaned}.png`;
    }
    const shortHash = picture.hash.replaceAll(/[^\w-]/gu, '').slice(0, 8);
    return shortHash === '' ? 'map-art.png' : `map-art-${shortHash}.png`;
}
