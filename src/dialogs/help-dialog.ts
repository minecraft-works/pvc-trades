/**
 * The help dialog: three tabs (the table, the search, the keys) of samples
 * drawn as in the app, each with a caption of a few words. Loaded on demand
 * (ADR-021) by app/help-setup.ts; its content is the data in help-content.ts,
 * rendered on the first opening. It opens on the tab it was left on.
 *
 * @module dialogs/help-dialog
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { DIALOG_IDS } from '../constants.js';
import { getElement } from '../rendering/dom.js';
import { replaceContent } from '../rendering/render.js';
import { openDialog } from './dialog-utilities.js';
import { HELP_TABS } from './help-content.js';
import type { HelpGroup, HelpItem, HelpTab } from './help-samples.js';

let rendered = false;

/**
 * The sample, or for an icon, a colour or a symbol the words a screen reader reads instead
 * @param item - Help item
 * @returns The sample
 */
function sampleTemplate(item: HelpItem): TemplateResult | string {
    return item.name === undefined
        ? item.sample
        : html`<span aria-hidden="true">${item.sample}</span><span class="visually-hidden">${item.name}</span>`;
}

/**
 * The longer story the tooltip tells, for screen readers
 * @param item - Help item
 * @returns Visually hidden text, or nothing
 */
function moreTemplate(item: HelpItem): TemplateResult | typeof nothing {
    return item.more === undefined ? nothing : html`<span class="visually-hidden">. ${item.more}</span>`;
}

/**
 * The caption, followed for screen readers by the longer story the tooltip tells
 * @param item - Help item
 * @returns The caption
 */
function captionTemplate(item: HelpItem): TemplateResult {
    return html`${item.caption}${moreTemplate(item)}`;
}

/**
 * One sample with its caption
 * @param item - Help item
 * @returns A term and its description
 */
function chipTemplate(item: HelpItem): TemplateResult {
    return html`<div class="help-item ${item.numeric === true ? 'help-item--numeric' : ''}" title=${item.more ?? nothing}>
        <dt class="help-sample">${sampleTemplate(item)}</dt>
        <dd class="help-caption ${item.more === undefined ? '' : 'help-caption--more'}">${captionTemplate(item)}</dd>
    </div>`;
}

/**
 * One cell of the sample row: its column header, the cell and the caption under it
 * @param item - Help item
 * @returns A term and its description
 */
function cellTemplate(item: HelpItem): TemplateResult {
    return html`<div class="help-cell ${item.numeric === true ? 'help-cell--numeric' : ''}" title=${item.more ?? nothing}>
        <dt><span class="help-cell-heading">${item.heading ?? ''}</span><span class="help-sample help-cell-sample">${sampleTemplate(item)}</span></dt>
        <dd class="help-caption ${item.more === undefined ? '' : 'help-caption--more'}">${captionTemplate(item)}</dd>
    </div>`;
}

/**
 * One action of a one-line list, e.g. "Click: map"
 * @param item - Help item
 * @returns A list item
 */
function actionTemplate(item: HelpItem): TemplateResult {
    return html`<li title=${item.more ?? nothing}><span class="help-action">${sampleTemplate(item)}</span><span class="help-action-colon">: </span><span class="help-action-caption ${item.more === undefined ? '' : 'help-caption--more'}">${captionTemplate(item)}</span></li>`;
}

/**
 * The items of a group, laid out as it asks
 * @param group - Help group
 * @returns The list
 */
function groupBody(group: HelpGroup): TemplateResult {
    switch (group.layout) {
        case 'row': {
            return html`<dl class="help-row">${group.items.map(item => cellTemplate(item))}</dl>`;
        }
        case 'actions': {
            return html`<ul class="help-actions">${group.items.map(item => actionTemplate(item))}</ul>`;
        }
        default: {
            return html`<dl class="help-chips">${group.items.map(item => chipTemplate(item))}</dl>`;
        }
    }
}

/**
 * The groups of a tab in sections: a group with a title starts one, a group without goes on in the one before
 * @param groups - The tab's groups
 * @returns The groups of each section
 */
function sectionsOf(groups: readonly HelpGroup[]): HelpGroup[][] {
    const sections: HelpGroup[][] = [];
    for (const group of groups) {
        const current = sections.at(-1);
        if (current === undefined || group.title !== undefined) {
            sections.push([group]);
        } else {
            current.push(group);
        }
    }
    return sections;
}

/**
 * A section: its heading and the items of its groups, which share one sample column on a phone
 * @param groups - The section's groups, the first with its title
 * @param id - ID for its heading
 * @returns The section
 */
function sectionTemplate(groups: readonly HelpGroup[], id: string): TemplateResult {
    const title = groups[0]?.title;
    if (title === undefined) {
        return html`<div class="help-section">${groups.map(group => groupBody(group))}</div>`;
    }
    return html`<section class="help-section" aria-labelledby=${id}>
        <h3 id=${id} class="dialog-section-title">${title}</h3>
        ${groups.map(group => groupBody(group))}
    </section>`;
}

/**
 * A tab's panel. Focusable (tabindex 0, not -1): with no control inside, Tab must still reach it to scroll (Safari).
 * @param tab - Help tab
 * @param first - Whether it is the tab that shows first
 * @returns The panel
 */
function panelTemplate(tab: HelpTab, first: boolean): TemplateResult {
    return html`<div id="help-panel-${tab.id}" class="dialog-body help-panel" role="tabpanel" aria-labelledby="help-tab-${tab.id}" tabindex="0" ?hidden=${!first} ?autofocus=${first}>
        <div class="help-sections">${sectionsOf(tab.groups).map((groups, index) => sectionTemplate(groups, `help-${tab.id}-${String(index)}`))}</div>
        ${tab.note === undefined ? nothing : html`<p class="dialog-hint help-note">${tab.note}</p>`}
    </div>`;
}

/**
 * The tab buttons and their panels
 * @returns The dialog's content under its header
 */
function contentTemplate(): TemplateResult {
    return html`
        <div class="dialog-tabs" role="tablist" aria-label="Help topics">
            ${HELP_TABS.map((tab, index) => html`<button type="button" id="help-tab-${tab.id}" class="dialog-tab" role="tab" aria-selected=${String(index === 0)} aria-controls="help-panel-${tab.id}" tabindex=${index === 0 ? '0' : '-1'}>${tab.label}</button>`)}
        </div>
        ${HELP_TABS.map((tab, index) => panelTemplate(tab, index === 0))}
    `;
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
 * @param container - The dialog's content
 */
function wireTabs(container: HTMLElement): void {
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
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
    replaceContent(content, contentTemplate());
    wireTabs(content);
    getElement('close-help').addEventListener('click', () => { dialog.close(); });
}

/** Open the help dialog */
export function openHelp(): void {
    openDialog(DIALOG_IDS.HELP, renderOnce);
}
