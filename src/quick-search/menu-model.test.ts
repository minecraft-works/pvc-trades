/**
 * Unit tests for the pure field-menu rules in src/quick-search/menu-model.ts
 */
import { describe, expect, test } from 'vitest';

import { QUICK_SEARCH } from '../constants/thresholds.js';
import {
    getListLayout,
    getSubmenuQuery,
    getTypedSuggestions,
    keepHighlight,
    type MenuEntry,
    resolveHighlight,
    stepHighlight,
    type Suggestion,
} from './menu-model.js';

const heading = (label: string): Suggestion => ({ kind: 'heading', label });
const name = (value: string): Suggestion => ({ kind: 'name', name: value });
const toggle: MenuEntry = { kind: 'toggle', label: 'In stock', detail: 'Alt+1', title: '', checked: false, toggle: () => {} };

// Categories heading, two rows, Filters heading, one row
const menu: readonly Suggestion[] = [heading('Categories'), name('a'), name('b'), heading('Filters'), toggle];

describe('resolveHighlight', () => {
    test('keeps no highlight and a highlight on a row', () => {
        expect(resolveHighlight(menu, -1)).toBe(-1);
        expect(resolveHighlight(menu, 2)).toBe(2);
    });

    test('moves a highlight off a heading to the next row', () => {
        expect(resolveHighlight(menu, 0)).toBe(1);
        expect(resolveHighlight(menu, 3)).toBe(4);
    });

    test('keeps the highlight within a shorter list', () => {
        expect(resolveHighlight(menu, 9)).toBe(4);
    });

    test('falls back to the row before a trailing heading', () => {
        expect(resolveHighlight([name('a'), heading('Empty')], 1)).toBe(0);
    });

    test('has nothing to highlight in an empty list or one of headings', () => {
        expect(resolveHighlight([], 0)).toBe(-1);
        expect(resolveHighlight([heading('Only')], 0)).toBe(-1);
    });
});

describe('stepHighlight', () => {
    test('skips headings going down and up', () => {
        expect(stepHighlight(menu, -1, 1)).toBe(1);
        expect(stepHighlight(menu, 2, 1)).toBe(4);
        expect(stepHighlight(menu, 4, -1)).toBe(2);
    });

    test('leaves the list going up from the first row', () => {
        expect(stepHighlight(menu, 1, -1)).toBe(-1);
        expect(stepHighlight(menu, -1, -1)).toBe(-1);
    });

    test('stays on the last row going down', () => {
        expect(stepHighlight(menu, 4, 1)).toBe(4);
    });
});

describe('getTypedSuggestions', () => {
    const names = ['Diamond', 'Diamond block', 'Diamond pickaxe', 'Emerald'];

    test('lists matching item names before the menu rows', () => {
        const rows = getTypedSuggestions('diam', names, [toggle]);
        expect(rows.slice(0, -1).every(row => row.kind === 'name')).toBe(true);
        expect(rows.at(-1)).toBe(toggle);
    });

    test('suggests fewer names when the menu follows', () => {
        const many = Array.from({ length: 20 }, (_, index) => `Diamond ${String(index)}`);
        expect(getTypedSuggestions('diam', many, [])).toHaveLength(QUICK_SEARCH.MAX_SUGGESTIONS);
        expect(getTypedSuggestions('diam', many, [toggle])).toHaveLength(QUICK_SEARCH.MAX_SUGGESTIONS_WITH_MENU + 1);
    });

    test('suggests no names for an exact query or a single letter', () => {
        expect(getTypedSuggestions('"diamond"', names, [toggle])).toEqual([toggle]);
        expect(getTypedSuggestions('d', names, [])).toEqual([]);
    });

    test('drops the only name when it is what was typed', () => {
        expect(getTypedSuggestions('Emerald ', names, [])).toEqual([]);
    });
});

describe('getSubmenuQuery', () => {
    test('is the text typed after the base', () => {
        expect(getSubmenuQuery('diamond sto', 'diamond ')).toBe('sto');
    });

    test('is empty when the base text was changed', () => {
        expect(getSubmenuQuery('emerald', 'diamond')).toBe('');
    });
});

describe('getListLayout', () => {
    test('a list of item names is no menu', () => {
        expect(getListLayout({ kind: 'typing' }, [name('a')], 'grid')).toEqual({ isMenu: false, isGrid: false, isPanel: false });
    });

    test('the root menu follows the field layout and a submenu its own, in the field menu\'s panel', () => {
        expect(getListLayout({ kind: 'root' }, menu, 'grid')).toEqual({ isMenu: true, isGrid: true, isPanel: true });
        expect(getListLayout({ kind: 'root' }, menu, undefined)).toEqual({ isMenu: true, isGrid: false, isPanel: false });
        const submenu = { id: 'shops', title: 'Shops', layout: 'list', getEntries: () => [] } as const;
        // A list submenu of a grid menu keeps the panel's place and width: only its rows are a list
        expect(getListLayout({ kind: 'submenu', submenu }, menu, 'grid')).toEqual({ isMenu: true, isGrid: false, isPanel: true });
        expect(getListLayout({ kind: 'submenu', submenu }, menu, undefined)).toEqual({ isMenu: true, isGrid: false, isPanel: false });
    });
});

describe('keepHighlight', () => {
    const recent = (id: string): Suggestion => ({ id, kind: 'recent', label: id, spoken: id, restore: () => {}, forget: () => {} });
    const lens = (label: string): Suggestion => ({
        kind: 'action', action: { label, detail: '1', actionLabel: 'Only buy items in this category', tone: 'what', accept: () => {} },
    });
    const categories: readonly Suggestion[] = [heading('Categories'), lens('Food'), lens('Gear')];
    const withRecent = (...ids: readonly string[]): readonly Suggestion[] => [heading('Recent'), ...ids.map(id => recent(id)), ...categories];

    test('stays on the same row when rows are added above it', () => {
        // "Gear" was at 2; a Recent section above moves it to 5
        expect(keepHighlight(categories, 2, withRecent('elytra', 'sword'))).toBe(5);
    });

    test('stays on the same row when rows are rebuilt with new counts', () => {
        expect(keepHighlight(categories, 1, [heading('Categories'), lens('Food'), lens('Gear')])).toBe(1);
    });

    test('a forgotten row hands the highlight to the next one in its section', () => {
        expect(keepHighlight(withRecent('a', 'b', 'c'), 1, withRecent('b', 'c'))).toBe(1);
    });

    test('the last row of a section hands it to the one before', () => {
        expect(keepHighlight(withRecent('a', 'b'), 2, withRecent('a'))).toBe(1);
    });

    test('an emptied section falls back to the same place in the list', () => {
        expect(keepHighlight(withRecent('a'), 1, categories)).toBe(1);
    });

    test('keeps no highlight', () => {
        expect(keepHighlight(categories, -1, withRecent('a'))).toBe(-1);
    });
});