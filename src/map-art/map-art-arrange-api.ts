/**
 * Saving and removing larger map art pictures arranged by hand (ADR-049): the
 * sync Worker's `POST /map-art/piece` and `DELETE /map-art/piece/<key>`, and
 * the groups made by hand for the Similar order (`POST /map-art/groups`,
 * `DELETE /map-art/groups/<id>`, section 15) and the stacks of near copies
 * (`POST /map-art/stacks`, section 17), with
 * this browser's device token (a trusted account's only). The page's loaded
 * index changes at once; the Worker's copy follows within minutes. Lazy, with
 * the Map Art page.
 *
 * @module map-art/map-art-arrange-api
 */

import * as v from 'valibot';

import { STORAGE_KEYS } from '../constants/storage-keys.js';
import type { MapArtIndex } from '../contracts/map-art-index.js';
import { mapArtPieceKeyText } from '../contracts/map-art-piece-key.js';
import { DeviceCredentialsSchema } from '../contracts/sync-devices.js';
import { configStore } from '../stores/config-store.js';
import type { Cell } from './map-art-arrange-model.js';
import { changeMapArtGroups, changeMapArtIndex, changeMapArtStacks } from './map-art-client.js';

/** A larger picture to save */
export interface ArrangedPiece {
    readonly name: string;
    readonly width: number;
    readonly height: number;
    /** Row by row; undefined for an empty square (null in JSON) */
    readonly cells: readonly (Cell | undefined)[];
}

/** How saving or removing went */
export type ArrangeOutcome = 'done' | 'not-paired' | 'not-trusted' | 'rate-limited' | 'missing' | 'failed';

/**
 * This browser's device token, when it is paired with device sync
 * @returns The token, or undefined
 */
function deviceToken(): string | undefined {
    try {
        const parsed = v.safeParse(DeviceCredentialsSchema, JSON.parse(localStorage.getItem(STORAGE_KEYS.SYNC_DEVICE) ?? 'null'));
        return parsed.success ? parsed.output.token : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Whether this browser can try to arrange: it is paired and there is a sync Worker
 * @returns True when a save can be sent
 */
export function canArrange(): boolean {
    return configStore.get().syncUrl !== undefined && deviceToken() !== undefined;
}

/**
 * A piece's key: the SHA-256 of its layout text, as the Worker computes it
 * @param piece - Its size and cells
 * @returns Lowercase hex
 */
export async function pieceKey(piece: ArrangedPiece): Promise<string> {
    const text = mapArtPieceKeyText(piece);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
    return [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Send a request to the sync Worker with this browser's token
 * @param path - Path, e.g. `/map-art/piece`
 * @param init - Method and JSON body
 * @param init.method - HTTP method
 * @param init.body - JSON body, if any
 * @returns How it went
 */
async function send(path: string, init: { readonly method: string; readonly body?: unknown }): Promise<ArrangeOutcome> {
    const { syncUrl } = configStore.get();
    const token = deviceToken();
    if (syncUrl === undefined || token === undefined) { return 'not-paired'; }
    try {
        const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
        if (init.body !== undefined) { headers['Content-Type'] = 'application/json'; }
        const response = await fetch(new URL(path.slice(1), syncUrl.endsWith('/') ? syncUrl : `${syncUrl}/`), {
            method: init.method,
            headers,
            ...(init.body !== undefined && { body: JSON.stringify(init.body) }),
        });
        if (response.ok) { return 'done'; }
        const outcomes: Readonly<Record<number, ArrangeOutcome>> = { 401: 'not-paired', 403: 'not-trusted', 409: 'missing', 429: 'rate-limited' };
        return outcomes[response.status] ?? 'failed';
    } catch {
        return 'failed';
    }
}

/**
 * Save a larger picture arranged by hand, and show it on the page at once in
 * place of every other larger picture with any of its maps (the Worker
 * replaces those too)
 * @param historyUrl - The history Worker, whose loaded index gains it
 * @param piece - Its name, size and cells
 * @returns How it went
 */
export async function savePiece(historyUrl: string, piece: ArrangedPiece): Promise<ArrangeOutcome> {
    const outcome = await send('/map-art/piece', { method: 'POST', body: { name: piece.name, width: piece.width, height: piece.height, cells: piece.cells } });
    if (outcome !== 'done') { return outcome; }
    const key = await pieceKey(piece);
    const at = Math.floor(Date.now() / 1000);
    const maps = new Set(piece.cells.flatMap(cell => (cell ? [cell.hash] : [])));
    const overlaps = (cells: MapArtIndex['pieces'][number]['cells']): boolean => cells.some(cell => (cell ? maps.has(cell[0]) : false));
    await changeMapArtIndex(historyUrl, (index) => {
        const places = index.pieces.filter(entry => entry.key !== key && overlaps(entry.cells)).flatMap(entry => entry.places);
        return {
            ...index,
            pieces: [
                { key, at, places, name: piece.name, width: piece.width, height: piece.height, cells: piece.cells.map(cell => cell && [cell.hash, cell.rotation]) },
                ...index.pieces.filter(entry => entry.key !== key && !overlaps(entry.cells)),
            ],
        };
    });
    return 'done';
}

/**
 * Take a larger picture off the website, and off the page at once
 * @param historyUrl - The history Worker, whose loaded index loses it
 * @param key - The piece's key
 * @returns How it went
 */
export async function removePiece(historyUrl: string, key: string): Promise<ArrangeOutcome> {
    const outcome = await send(`/map-art/piece/${key}`, { method: 'DELETE' });
    if (outcome === 'done') {
        await changeMapArtIndex(historyUrl, index => ({ ...index, pieces: index.pieces.filter(entry => entry.key !== key) }));
    }
    return outcome;
}

/**
 * An id for a new group made by hand
 * @returns 16 random hex digits
 */
export function newGroupId(): string {
    return [...crypto.getRandomValues(new Uint8Array(8))].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Put maps in a group made by hand (made if new), or back to the automatic
 * grouping, and show it on the page at once
 * @param historyUrl - The history Worker, whose loaded groups change
 * @param maps - The maps of the photos moved
 * @param to - The group, or undefined for back to automatic
 * @returns How it went
 */
export async function moveToGroup(historyUrl: string, maps: readonly string[], to: string | undefined): Promise<ArrangeOutcome> {
    const outcome = await send('/map-art/groups', { method: 'POST', body: to === undefined ? { maps } : { maps, to } });
    if (outcome === 'done') {
        await changeMapArtGroups(historyUrl, (groups) => {
            const changed = new Map(groups);
            for (const hash of maps) {
                if (to === undefined) { changed.delete(hash); } else { changed.set(hash, to); }
            }
            return changed;
        });
    }
    return outcome;
}

/**
 * Ungroup a group made by hand: its photos go back to the automatic grouping
 * @param historyUrl - The history Worker, whose loaded groups change
 * @param id - The group
 * @returns How it went
 */
export async function ungroup(historyUrl: string, id: string): Promise<ArrangeOutcome> {
    const outcome = await send(`/map-art/groups/${id}`, { method: 'DELETE' });
    if (outcome === 'done') {
        await changeMapArtGroups(historyUrl, groups => new Map([...groups].filter(([, group]) => group !== id)));
    }
    return outcome;
}

/**
 * Stack photos by hand (`to` a stack made if new, or `apart` each on its own),
 * or give them back to the automatic stacks of near copies (section 17), and
 * show it on the page at once
 * @param historyUrl - The history Worker, whose loaded stacks change
 * @param photos - The photos: pictures' hashes, larger pictures' keys
 * @param to - The stack, `apart`, or undefined for back to automatic
 * @returns How it went
 */
export async function stackByHand(historyUrl: string, photos: readonly string[], to: string | undefined): Promise<ArrangeOutcome> {
    const outcome = await send('/map-art/stacks', { method: 'POST', body: to === undefined ? { photos } : { photos, to } });
    if (outcome === 'done') {
        await changeMapArtStacks(historyUrl, (stacks) => {
            const changed = new Map(stacks);
            for (const photo of photos) {
                if (to === undefined) { changed.delete(photo); } else { changed.set(photo, to); }
            }
            return changed;
        });
    }
    return outcome;
}

/**
 * What to tell the player when saving or removing didn't work
 * @param outcome - How it went
 * @returns The message
 */
export function describeOutcome(outcome: Exclude<ArrangeOutcome, 'done'>): string {
    const messages: Readonly<Record<Exclude<ArrangeOutcome, 'done'>, string>> = {
        'not-paired': 'Turn on Sync in this browser first: arranging map art is saved with your account.',
        'not-trusted': 'Your account may not change the map art on the website (it is not a trusted one).',
        'rate-limited': 'Too many changes at once. Wait a minute and try again.',
        'missing': 'One of these maps is not on the website yet. Add it from the game first.',
        'failed': 'Couldn\u2019t save. Check your connection and try again.',
    };
    return messages[outcome];
}
