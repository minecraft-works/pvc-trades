/**
 * DOM of a search field's open list (WAI-ARIA listbox): sections with an
 * optional heading, each a group of option rows (see autocomplete.ts).
 *
 * @module quick-search/menu-list
 */

import type { Selectable, Suggestion } from './menu-model.js';

const ARIA_LABEL = 'aria-label';

/** Renders rows into a listbox; one per field, so element IDs stay unique */
export interface MenuListRenderer {
    /**
     * Replace the list's rows
     * @returns The option element of each row by index (undefined for headings)
     */
    render: (suggestions: readonly Suggestion[]) => readonly (HTMLLIElement | undefined)[];
}

/**
 * Fill a menu row: an optional leading symbol, the label and muted detail
 * @param option - Row to fill
 * @param icon - Symbol that carries state or direction (☐/☑, ‹), if any
 * @param label - Main text
 * @param detail - Muted text after the label
 */
function appendParts(option: HTMLLIElement, icon: string | undefined, label: string, detail: string): void {
    if (icon !== undefined) {
        const iconElement = document.createElement('span');
        iconElement.className = 'suggestion-icon';
        iconElement.setAttribute('aria-hidden', 'true');
        iconElement.textContent = icon;
        option.append(iconElement);
    }
    const labelElement = document.createElement('span');
    labelElement.className = 'suggestion-label';
    labelElement.textContent = label;
    const detailElement = document.createElement('span');
    detailElement.className = 'suggestion-detail';
    detailElement.textContent = detail;
    option.append(labelElement, detailElement);
}

/**
 * Build the list entry for a suggestion
 * @param suggestion - Row to show
 * @param option - List element to fill
 */
function fillOption(suggestion: Selectable, option: HTMLLIElement): void {
    switch (suggestion.kind) {
        case 'name': {
            option.textContent = suggestion.name;
            return;
        }
        case 'back': {
            option.classList.add('search-suggestion-back');
            option.setAttribute(ARIA_LABEL, `Back from ${suggestion.label}`);
            appendParts(option, '‹', suggestion.label, '');
            return;
        }
        case 'action': {
            const { label, detail, spokenDetail = detail, actionLabel, tone, current, empty, disabled } = suggestion.action;
            option.classList.add('search-suggestion-action', `search-suggestion--${tone}`);
            option.classList.toggle('is-current', current === true);
            option.classList.toggle('is-empty', empty === true);
            option.classList.toggle('is-disabled', disabled === true);
            if (disabled) { option.setAttribute('aria-disabled', 'true'); }
            option.setAttribute(ARIA_LABEL, `${actionLabel}: ${label}, ${spokenDetail}${current ? ', active' : ''}`);
            appendParts(option, undefined, label, detail);
            return;
        }
        case 'toggle': {
            // Same look as a picked category: no checkbox glyph, ticked filters are marked like the active category
            option.classList.add('search-suggestion-toggle', 'search-suggestion--how');
            option.classList.toggle('is-current', suggestion.checked);
            option.setAttribute('aria-checked', String(suggestion.checked));
            option.title = suggestion.title;
            appendParts(option, undefined, suggestion.label, suggestion.detail);
            return;
        }
        case 'submenu': {
            option.classList.add('search-suggestion-submenu', `search-suggestion--${suggestion.tone}`);
            option.setAttribute(ARIA_LABEL, `${suggestion.label}, ${suggestion.detail}, opens a list`);
            appendParts(option, undefined, suggestion.label, `${suggestion.detail} ›`);
            return;
        }
        case 'recent': {
            option.classList.add('search-suggestion-recent');
            option.setAttribute(ARIA_LABEL, `Search again: ${suggestion.spoken}`);
            option.setAttribute('aria-keyshortcuts', 'Delete');
            option.title = suggestion.label;
            appendParts(option, undefined, suggestion.label, '');
            // The ✕ takes the place of the detail
            option.querySelector('.suggestion-detail')?.replaceWith(createForgetButton(suggestion.forget));
            return;
        }
    }
}

/**
 * The ✕ of a recent search. Not a button of its own (an option holds no
 * controls): the keyboard forgets with Delete, and the option says so.
 * @param forget - Forget the search
 * @returns The ✕ element
 */
function createForgetButton(forget: () => void): HTMLSpanElement {
    const element = document.createElement('span');
    element.className = 'suggestion-forget touch-reach';
    element.setAttribute('aria-hidden', 'true');
    element.title = 'Forget (Delete)';
    element.textContent = '✕';
    element.addEventListener('mousedown', (event) => {
        // Not a pick of the row
        event.preventDefault();
        event.stopPropagation();
        forget();
    });
    return element;
}

/**
 * Tell each section's group how many rows it needs in two or three columns
 * (--rows-2, --rows-3), so a grid can fill top to bottom: an alphabetical
 * list reads down a column.
 * @param sections - Rendered menu sections
 */
function setRowCounts(sections: readonly HTMLLIElement[]): void {
    for (const section of sections) {
        const group = section.querySelector<HTMLElement>('.search-suggestion-group');
        const count = group?.childElementCount ?? 0;
        group?.style.setProperty('--rows-2', String(Math.ceil(count / 2)));
        group?.style.setProperty('--rows-3', String(Math.ceil(count / 3)));
    }
}

/**
 * Create the renderer for a field's list
 * @param list - The listbox element
 * @param idPrefix - Unique prefix for option and heading IDs
 * @param onPick - Called on mousedown on a row, with its index
 * @returns The renderer
 */
export function createMenuListRenderer(list: HTMLUListElement, idPrefix: string, onPick: (suggestion: Selectable, index: number) => void): MenuListRenderer {
    let sectionCount = 0;

    function createOption(suggestion: Selectable, index: number): HTMLLIElement {
        const option = document.createElement('li');
        option.id = `${idPrefix}-${index}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', 'false');
        fillOption(suggestion, option);
        // mousedown (not click) so the field keeps focus
        option.addEventListener('mousedown', (event) => {
            event.preventDefault();
            onPick(suggestion, index);
        });
        return option;
    }

    /**
     * Start a section of the list: a heading (if any) and a group for its rows.
     * Sections let the menu style its tiers differently (filters as pills, categories as tiles).
     * @param heading - Heading that starts the section; none for rows above the first heading
     * @returns The section element and the group its rows go in
     */
    function createSection(heading?: Extract<Suggestion, { kind: 'heading' }>): { section: HTMLLIElement; group: HTMLUListElement } {
        const section = document.createElement('li');
        section.setAttribute('role', 'presentation');
        section.className = 'search-suggestion-section';
        const group = document.createElement('ul');
        group.setAttribute('role', 'group');
        group.className = 'search-suggestion-group';
        if (heading) {
            if (heading.section) { section.dataset['section'] = heading.section; }
            // An unlabelled heading only starts a section for the layout
            if (heading.label) {
                const title = document.createElement('div');
                title.id = `${idPrefix}-section-${String(sectionCount++)}`;
                title.className = 'search-suggestion-heading';
                title.textContent = heading.label;
                group.setAttribute('aria-labelledby', title.id);
                section.append(title);
            }
        }
        section.append(group);
        return { section, group };
    }

    function render(suggestions: readonly Suggestion[]): readonly (HTMLLIElement | undefined)[] {
        const sections: HTMLLIElement[] = [];
        const options: (HTMLLIElement | undefined)[] = [];
        let group: HTMLUListElement | undefined;
        for (const [index, suggestion] of suggestions.entries()) {
            if (suggestion.kind === 'heading' || !group) {
                const created = createSection(suggestion.kind === 'heading' ? suggestion : undefined);
                sections.push(created.section);
                group = created.group;
            }
            if (suggestion.kind === 'heading') {
                options.push(undefined);
                continue;
            }
            const option = createOption(suggestion, index);
            group.append(option);
            options.push(option);
        }
        setRowCounts(sections);
        list.replaceChildren(...sections);
        return options;
    }

    return { render };
}
