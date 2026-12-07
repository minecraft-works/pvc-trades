/**
 * The Biomes row of a field menu, under "Browse by" on both fields: it opens
 * the list of biomes (one per field, on top of the category), each with the
 * number of results picking it would show. Biomes whose name matches the
 * typed text follow the row, so "jungle" finds the biome without opening its
 * list (see ADR-023).
 *
 * @module quick-search/biome-menu
 */

import { type Biome, type BiomeId, BIOMES, paysWithBiome, receivesFromBiome } from '../search/biomes.js';
import { getScopeBiome, type SearchSide } from '../search/scope.js';
import type { Trade } from '../types.js';
import type { FieldMenuDeps } from './field-menu-deps.js';
import { byLabel, plural } from './menu-format.js';
import type { ActionSuggestion, MenuEntry, Submenu } from './menu-model.js';
import { BIOME_SUBMENU_ID } from './submenu-ids.js';

/** Biomes whose name matches the typed text, listed after the Biomes row */
const MAX_TYPED_BIOMES = 3;

/** Letters to type before biomes are offered by name */
const MIN_TYPED_BIOME_CHARS = 3;

const BIOME_BY_ID: ReadonlyMap<BiomeId, Biome> = new Map(BIOMES.map(biome => [biome.id, biome]));
const MENU_BIOMES: readonly Biome[] = BIOMES.toSorted(byLabel);

/** What the biome rows need */
interface BiomeMenuOptions {
    /** Buying or Paying */
    readonly side: SearchSide;
    readonly deps: FieldMenuDeps;
    /** Results each biome would show with the current search (loads the biome rules) */
    readonly countBiomes: () => ReadonlyMap<BiomeId, number>;
}

/** The biome rows of one field's menu */
interface BiomeMenu {
    /**
     * The Biomes row, then the biomes named by the typed text
     * @param typed - Text typed in the field
     */
    readonly getEntries: (typed: string) => readonly MenuEntry[];
}

/**
 * Biomes whose name contains the text
 * @param text - Typed text
 * @returns Biomes, by name; all of them for no text
 */
function matchBiomes(text: string): readonly Biome[] {
    const typed = text.trim().toLowerCase();
    return typed ? MENU_BIOMES.filter(biome => biome.label.toLowerCase().includes(typed)) : MENU_BIOMES;
}

/**
 * Whether a trade is in a biome on one field's side
 * @param side - Buying (received item) or Paying (cost items)
 * @returns Check for a trade and a biome ID
 */
export function biomeCheck(side: SearchSide): (trade: Trade, id: BiomeId) => boolean {
    const isIn = side === 'buy' ? receivesFromBiome : paysWithBiome;
    return (trade, id) => {
        const biome = BIOME_BY_ID.get(id);
        return biome !== undefined && isIn(trade, biome);
    };
}

/**
 * Build the biome rows of one field's menu
 * @param options - The field, the host callbacks and the biome counts
 * @returns The rows under "Browse by"
 */
export function createBiomeMenu(options: BiomeMenuOptions): BiomeMenu {
    const { side, deps, countBiomes } = options;

    /**
     * A biome tile in the Biomes submenu; picking it closes the menu, like a shop
     * @param biome - Biome
     * @param count - Results picking it would show
     * @returns Menu row
     */
    function biomeAction(biome: Biome, count: number): MenuEntry {
        const current = getScopeBiome(deps.getScope(), side) === biome.id;
        const action: ActionSuggestion = {
            current,
            label: biome.label,
            detail: count.toLocaleString(),
            spokenDetail: plural(count, 'trade'),
            actionLabel: side === 'buy' ? 'Only buy items from this biome' : 'Only pay with items from this biome',
            tone: 'what',
            empty: count === 0,
            accept: () => { deps.setBiome(side, current ? undefined : biome.id); },
        };
        return { kind: 'action', action };
    }

    /**
     * The Biomes submenu: every biome with the number of results picking it
     * would show, filtered by the text typed since opening it
     * @param query - Text typed in the submenu
     * @returns Menu rows
     */
    function getBiomeEntries(query: string): readonly MenuEntry[] {
        const counts = countBiomes();
        // An unlabelled section, so the grid lays the biomes out (the back row names the list)
        return [
            { kind: 'heading', label: '', section: 'biomes' },
            ...matchBiomes(query).map(biome => biomeAction(biome, counts.get(biome.id) ?? 0)),
        ];
    }

    const biomeSubmenu: Submenu = { id: BIOME_SUBMENU_ID, title: 'Biomes', layout: 'grid', getEntries: getBiomeEntries };

    /**
     * Biomes named by the typed text, offered after the Biomes row, so
     * "jungle" finds the biome without opening its list
     * @param typed - Text typed in the field
     * @returns Menu rows; none for fewer than three letters
     */
    function getTypedBiomes(typed: string): readonly MenuEntry[] {
        if (typed.trim().length < MIN_TYPED_BIOME_CHARS) { return []; }
        const found = matchBiomes(typed).slice(0, MAX_TYPED_BIOMES);
        if (found.length === 0) { return []; }
        const counts = countBiomes();
        return found.map(biome => biomeAction(biome, counts.get(biome.id) ?? 0));
    }

    /**
     * The Biomes row under "Browse by": the picked biome, if any
     * @returns Menu row
     */
    function biomeTile(): MenuEntry {
        const id = getScopeBiome(deps.getScope(), side);
        const picked = id === undefined ? undefined : BIOME_BY_ID.get(id);
        return { kind: 'submenu', label: 'Biomes', detail: picked?.label ?? '', tone: 'what', submenu: biomeSubmenu };
    }

    return { getEntries: typed => [biomeTile(), ...getTypedBiomes(typed)] };
}
