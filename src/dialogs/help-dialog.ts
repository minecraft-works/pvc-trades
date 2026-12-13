/**
 * The help dialog: three tabs (the table, the search, the keys), each a
 * legend: lists of rows, a caption of a few words on the left and its sample
 * drawn as in the app on the right. A row with more to tell is a button that
 * shows it under the row. Loaded on demand (ADR-021) by app/help-setup.ts;
 * its content is the data in help-content.ts, rendered on the first opening.
 * It opens on the tab it was left on; its tabs slide and swipe (dialogs/tab-swipe.ts).
 *
 * @module dialogs/help-dialog
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { DIALOG_IDS } from '../constants/selectors.js';
import { getElement } from '../rendering/dom.js';
import { svgIcon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import { openDialog } from './dialog-utilities.js';
import { HELP_TABS } from './help-content.js';
import { type HelpGroup, type HelpItem, type HelpTab, isByPointer, mouseText, pointerText } from './help-samples.js';

let rendered = false;

/** The chevron of a row with more to tell (icons-extra's chevronDown, drawn here so the help chunk needs no other) */
const CHEVRON = svgIcon('M4 6l4 4 4-4');

/**
 * The sample, or for an icon, a colour or a symbol the words a screen reader reads instead
 * @param item - Help item
 * @returns The sample
 */
function sampleTemplate(item: HelpItem): TemplateResult | string {
    const sample = isByPointer(item.sample) ? pointerText(item.sample) : item.sample;
    return item.name === undefined
        ? sample
        : html`<span aria-hidden="true">${sample}</span><span class="visually-hidden">${item.name}</span>`;
}

/**
 * A row's content, left to right: the caption (over the column header, for the sample row), the sample, and a
 * slot for the chevron, empty when there is no more to tell, so every sample ends at one x
 * @param item - Help item
 * @returns The row's content
 */
function rowContent(item: HelpItem): TemplateResult {
    const heading = item.heading === undefined ? nothing : html`<span class="dialog-row-meta help-heading">${item.heading}</span>`;
    return html`<span class="dialog-row-main"><span class="dialog-row-title help-caption">${item.caption}</span>${heading}</span>
        <span class="help-sample">${sampleTemplate(item)}</span>
        <span class="help-chevron" aria-hidden="true">${item.more === undefined ? nothing : CHEVRON}</span>`;
}

/**
 * One row of the legend: a caption and its sample. With more to tell, the row is a button that shows it under the row.
 * @param item - Help item
 * @param id - ID for its explanation
 * @returns A list item
 */
function rowTemplate(item: HelpItem, id: string): TemplateResult {
    const itemClass = item.mouseOnly === true ? 'help-item--mouse' : '';
    if (item.more === undefined) {
        return html`<li class="help-item ${itemClass}"><div class="dialog-row help-entry">${rowContent(item)}</div></li>`;
    }
    return html`<li class="help-item ${itemClass}">
        <button type="button" class="dialog-row help-entry" aria-expanded="false" aria-controls=${id} title=${mouseText(item.more)}>${rowContent(item)}</button>
        <p id=${id} class="help-more" hidden>${pointerText(item.more)}</p>
    </li>`;
}

/**
 * A group: its heading over its rows
 * @param group - Help group
 * @param id - ID for its heading, and the prefix of its rows' explanations
 * @returns The section
 */
function sectionTemplate(group: HelpGroup, id: string): TemplateResult {
    return html`<section class="help-section ${group.layout === 'row' ? 'help-section--row' : ''}" aria-labelledby=${id}>
        <h3 id=${id} class="dialog-section-title">${pointerText(group.title)}</h3>
        <ul class="dialog-rows help-list">${group.items.map((item, index) => rowTemplate(item, `${id}-more-${String(index)}`))}</ul>
    </section>`;
}

/**
 * A column of the trade row figure: the table's column header, the cell, and the caption under it, the longer
 * story its tooltip (the figure is only shown to a mouse)
 * @param item - Help item
 * @returns The column
 */
function figureCellTemplate(item: HelpItem): TemplateResult {
    const more = item.more === undefined ? undefined : mouseText(item.more);
    const story = more === undefined ? nothing : html`<span class="visually-hidden">. ${more}</span>`;
    return html`<div class="help-cell ${more === undefined ? '' : 'help-cell--more'}" title=${more ?? nothing}>
        <span class="help-cell-heading">${item.heading ?? ''}</span>
        <span class="help-sample help-cell-sample">${sampleTemplate(item)}</span>
        <span class="help-cell-caption">${item.caption}${story}</span>
    </div>`;
}

/**
 * A `row` group as the table draws a row, across the panel: shown instead of its list on a desktop (help-dialog.css)
 * @param group - Help group with the `row` layout
 * @returns The figure
 */
function rowFigureTemplate(group: HelpGroup): TemplateResult {
    return html`<figure class="help-row-figure">
        <figcaption class="dialog-section-title">${pointerText(group.title)}</figcaption>
        <div class="help-row">${group.items.map(item => figureCellTemplate(item))}</div>
    </figure>`;
}

/**
 * A tab's panel. Focusable (tabindex 0, not -1): Tab must still reach it to scroll (Safari).
 * @param tab - Help tab
 * @param first - Whether it is the tab that shows first
 * @returns The panel
 */
function panelTemplate(tab: HelpTab, first: boolean): TemplateResult {
    let section = 0;
    const columns = tab.columns.map(groups => html`<div class="help-column">${groups.map((group) => {
        section += 1;
        return sectionTemplate(group, `help-${tab.id}-${String(section)}`);
    })}</div>`);
    const figures = tab.columns.flat().filter(group => group.layout === 'row').map(group => rowFigureTemplate(group));
    return html`<div id="help-panel-${tab.id}" class="dialog-body help-panel" role="tabpanel" aria-labelledby="help-tab-${tab.id}" tabindex="0" ?hidden=${!first} ?autofocus=${first}>
        ${figures}
        <div class="help-columns">${columns}</div>
        ${tab.note === undefined ? nothing : html`<p class="dialog-hint help-note">${tab.note}</p>`}
    </div>`;
}

/**
 * Show or hide the explanation under a row that was tapped
 * @param event - A click in the help
 */
function toggleExplanation(event: Event): void {
    const row = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button.help-entry') : undefined;
    const id = row?.getAttribute('aria-controls') ?? undefined;
    const explanation = id === undefined ? undefined : document.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
    if (!row || !explanation) { return; }
    const expanded = row.getAttribute('aria-expanded') !== 'true';
    row.setAttribute('aria-expanded', String(expanded));
    explanation.hidden = !expanded;
}
/**
 * A tab button, on the header's line
 * @param tab - The tab
 * @param selected - Whether it is the tab shown
 * @returns The button
 */
function tabTemplate(tab: HelpTab, selected: boolean): TemplateResult {
    return html`<button type="button" id="help-tab-${tab.id}" class="dialog-tab" role="tab" aria-selected=${String(selected)} aria-controls="help-panel-${tab.id}" tabindex=${selected ? '0' : '-1'}>${tab.label}</button>`;
}

/**
 * The tab buttons
 * @returns The tabs
 */
function tabsTemplate(): TemplateResult {
    return html`${HELP_TABS.map((tab, index) => tabTemplate(tab, index === 0))}`;
}

/**
 * The tabs' panels
 * @returns The dialog's content under its header
 */
function contentTemplate(): TemplateResult {
    return html`${HELP_TABS.map((tab, index) => panelTemplate(tab, index === 0))}`;
}

/**
 * Show a tab's panel; the panel shown takes the focus when the dialog opens again
 * @param tabs - The tab buttons
 * @param selected - The tab to show
 */
function selectTab(tabs: readonly HTMLButtonElement[], selected: HTMLButtonElement): void {
    for (const tab of tabs) {
        const isSelected = tab === selected;
        tab.setAttribute('aria-selected', String(isSelected));
        tab.tabIndex = isSelected ? 0 : -1;
        const panelId = tab.getAttribute('aria-controls') ?? undefined;
        const panel = panelId === undefined ? undefined : document.querySelector<HTMLElement>(`#${CSS.escape(panelId)}`);
        if (panel) {
            panel.hidden = !isSelected;
            panel.autofocus = isSelected;
        }
    }
}

/** Keys that move between the tabs (WAI-ARIA tabs pattern), to the index they lead to */
const TAB_KEYS: Readonly<Record<string, (index: number, count: number) => number>> = {
    ArrowRight: (index, count) => (index + 1) % count,
    ArrowLeft: (index, count) => (index + count - 1) % count,
    Home: () => 0,
    End: (_index, count) => count - 1,
};

/**
 * Wire the tabs: a click, the arrow keys, Home or End select a tab
 * @param tablist - The dialog's tabs
 */
function wireTabs(tablist: HTMLElement): void {
    const tabs = [...tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    for (const [index, tab] of tabs.entries()) {
        tab.addEventListener('click', () => { selectTab(tabs, tab); });
        tab.addEventListener('keydown', (event) => {
            const move = TAB_KEYS[event.key];
            const next = move ? tabs[move(index, tabs.length)] : undefined;
            if (!next) { return; }
            event.preventDefault();
            selectTab(tabs, next);
            next.focus();
        });
    }
}

/** Fill the dialog and wire its tabs and ✕, the first time it opens */
function renderOnce(): void {
    if (rendered) { return; }
    rendered = true;
    const dialog = getElement<HTMLDialogElement>(DIALOG_IDS.HELP);
    const content = getElement('help-content');
    const tablist = getElement('help-tabs');
    replaceContent(tablist, tabsTemplate());
    replaceContent(content, contentTemplate());
    wireTabs(tablist);
    // Its own chunk, shared with the cart: loaded from here, so the initial chunk does not list it
    import('./tab-swipe.js').then(({ attachTabSlide }) => { attachTabSlide({ tablist, host: content }); })
        .catch(() => { /* the tabs switch at once without it */ });
    content.addEventListener('click', toggleExplanation);
    getElement('close-help').addEventListener('click', () => { dialog.close(); });
}

/** Open the help dialog */
export function openHelp(): void {
    openDialog(DIALOG_IDS.HELP, renderOnce);
}
