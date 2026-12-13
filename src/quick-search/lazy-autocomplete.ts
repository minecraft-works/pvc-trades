/**
 * A search field's menu whose code loads on demand (ADR-021): the first
 * render opens no menu, so autocomplete.ts (with its view, keys and picks)
 * is its own chunk. It starts loading as the fields are set up; until it is
 * in, the keys act as for a closed menu (Alt+↓ and a fresh Backspace in an
 * empty field still do theirs), and the latest opening asked for (a click,
 * typing, Alt+↓, a pill) runs once it arrives if the field still has the
 * focus. A failed load the user waits for is told and tried again at the
 * next use.
 *
 * @module quick-search/lazy-autocomplete
 */

import type { Autocomplete } from './autocomplete.js';
import type { FieldMenu } from './menu-model.js';

/** What the menu's chunk provides */
export interface AutocompleteModule {
    readonly createAutocomplete: (input: HTMLInputElement, getNames: () => readonly string[], menu: FieldMenu) => Autocomplete;
}

/** What a lazily loaded field menu needs */
export interface LazyAutocompleteOptions {
    /** Search field (its parent must be positioned) */
    readonly input: HTMLInputElement;
    /** Unique item names to suggest from */
    readonly getNames: () => readonly string[];
    /** Lenses, shops and filters of this field */
    readonly menu: FieldMenu;
    /** The menu's module, once it has loaded */
    readonly loaded: () => AutocompleteModule | undefined;
    /** Run work with the module once it is in; a failed load is told and tried again at the next use */
    readonly use: (work: (module: AutocompleteModule) => void) => void;
}

/**
 * Attach a menu to a search field that works once its code is in
 * @param options - The field, its names and menu, and the module's loader
 * @returns Autocomplete handler
 */
export function createLazyAutocomplete(options: LazyAutocompleteOptions): Autocomplete {
    const { input, getNames, menu, loaded, use } = options;
    let real: Autocomplete | undefined;
    // The latest opening asked for while the code loads
    let pending: ((autocomplete: Autocomplete) => void) | undefined;

    /**
     * The menu, created as soon as its code is in (it listens to the field from then on)
     * @returns The menu, or undefined while its code loads
     */
    function current(): Autocomplete | undefined {
        if (!real) {
            const module = loaded();
            if (module) { real = module.createAutocomplete(input, getNames, menu); }
        }
        return real;
    }

    function whenLoaded(next: (autocomplete: Autocomplete) => void): void {
        const autocomplete = current();
        if (autocomplete) {
            next(autocomplete);
            return;
        }
        pending = next;
        use(() => {
            const run = pending;
            pending = undefined;
            const arrived = current();
            if (run && arrived && document.activeElement === input) { run(arrived); }
        });
    }

    // Until the menu listens to the field itself: an event dispatched now does not reach a listener added now
    input.addEventListener('input', () => {
        if (!real) { whenLoaded((autocomplete) => { autocomplete.update(); }); }
    });
    input.addEventListener('click', () => {
        if (!real) { whenLoaded((autocomplete) => { autocomplete.openMenu(); }); }
    });

    function handleKeydown(event: KeyboardEvent): boolean {
        const autocomplete = current();
        if (autocomplete) { return autocomplete.handleKeydown(event); }
        if (event.isComposing) { return false; }
        if (event.key === 'Escape') {
            pending = undefined;
            return false;
        }
        if (event.key === 'ArrowDown' && event.altKey) {
            event.preventDefault();
            whenLoaded((loadedMenu) => { loadedMenu.openMenu(); });
            return true;
        }
        // A held key (auto-repeat after clearing the text) must not remove every pill
        if (event.key === 'Backspace' && !input.value && !event.repeat && menu.removeLast?.()) {
            event.preventDefault();
            return true;
        }
        return false;
    }

    return {
        handleKeydown,
        close: () => {
            pending = undefined;
            real?.close();
        },
        openMenu: (submenuId) => {
            if (!current()) { input.focus(); }
            whenLoaded((autocomplete) => { autocomplete.openMenu(submenuId); });
        },
        refresh: () => { current()?.refresh(); },
        update: () => { whenLoaded((autocomplete) => { autocomplete.update(); }); },
    };
}
