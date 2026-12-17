import { describe, expect, it } from 'vitest';

import { canShowAllSeen, createShownCheck, matchesBuyingText, stepOption } from './gallery-filter.js';
import type { KeyPress } from './views.js';

/**
 * A key press for the tests
 * @param key - The key
 * @param modifiers - Alt, Ctrl, ⌘ or Shift held
 * @returns The press
 */
function press(key: string, modifiers: Partial<KeyPress> = {}): KeyPress {
    return { key, altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...modifiers };
}

describe('matchesBuyingText', () => {
    it('needs every word, in any case and order', () => {
        expect(matchesBuyingText('Pink Hub signpost', 'signpost PINK')).toBe(true);
        expect(matchesBuyingText('Pink Hub signpost', 'signpost blue')).toBe(false);
        expect(matchesBuyingText('anything', '  ')).toBe(true);
    });

    it('leaves out excluded terms, a quoted one as a phrase', () => {
        expect(matchesBuyingText('Pink Hub signpost', 'signpost -pink')).toBe(false);
        expect(matchesBuyingText('Pink Hub signpost', 'signpost -"hub pink"')).toBe(true);
        expect(matchesBuyingText('Pink Hub signpost', 'signpost -"pink hub"')).toBe(false);
    });

    it('treats quotes as grouping only', () => {
        expect(matchesBuyingText('Berserk chestplate', '"berserk"')).toBe(true);
    });
});

describe('createShownCheck', () => {
    it('shows with All seen what the shops trade and what the Buying text names', () => {
        const shown = createShownCheck('all', { buy: 'signpost', pay: '' });
        expect(shown('Pink Hub signpost', false)).toBe(true);
        expect(shown('Penguin', true)).toBe(true);
        expect(shown('Penguin', false)).toBe(false);
    });

    it('shows everything with All seen and no Buying text', () => {
        expect(createShownCheck('all', { buy: '', pay: '' })('Penguin', false)).toBe(true);
    });

    it('shows only what the shops trade with In shops, or with a Paying text', () => {
        expect(createShownCheck('shops', { buy: 'signpost', pay: '' })('Pink Hub signpost', false)).toBe(false);
        expect(createShownCheck('all', { buy: '', pay: 'diamond' })('Penguin', false)).toBe(false);
        expect(createShownCheck('all', { buy: '', pay: 'diamond' })('Penguin', true)).toBe(true);
    });
});

describe('stepOption', () => {
    const sizes = [{ value: 'small', label: 'S' }, { value: 'medium', label: 'M' }, { value: 'large', label: 'L' }] as const;

    it('steps through a control\'s options with the arrows, round from either end', () => {
        expect(stepOption(sizes, 2, press('ArrowRight'))?.value).toBe('small');
        expect(stepOption(sizes, 0, press('ArrowLeft'))?.value).toBe('large');
        expect(stepOption(sizes, 0, press('ArrowRight'))?.value).toBe('medium');
        expect(stepOption(sizes, -1, press('ArrowRight'))?.value).toBe('small');
        expect(stepOption(sizes, 0, press('Enter'))).toBeUndefined();
    });

    it('leaves a key with a modifier to the browser: Alt+← is Back, not the next option', () => {
        expect(stepOption(sizes, 1, press('ArrowLeft', { altKey: true }))).toBeUndefined();
        expect(stepOption(sizes, 1, press('ArrowRight', { ctrlKey: true }))).toBeUndefined();
    });
});

describe('canShowAllSeen', () => {
    it('is off while the Paying field has text', () => {
        expect(canShowAllSeen(' ')).toBe(true);
        expect(canShowAllSeen('emerald')).toBe(false);
    });
});
