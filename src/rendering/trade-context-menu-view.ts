/**
 * The trade row context menu itself, loaded on demand (ADR-021) by
 * trade-context-menu.ts: what is in it (copy actions and wiki links) and
 * copying to the clipboard. Placing and closing the menu is the shared popup's job.
 *
 * @module rendering/trade-context-menu-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { CONTEXT_MENU } from '../constants.js';
import { formatAdvertisement, formatChatMessages, formatCoordinatesList } from '../trade-share.js';
import type { FilterResult } from '../types.js';
import { getTradeWikiLinks } from '../wiki-link.js';
import { createMenuPopup, type MenuPosition } from './context-menu-popup.js';
import { icon } from './icons.js';
import { extraIcon } from './icons-extra.js';
import { replaceContent } from './render.js';

/** The menu element and its opening */
export interface ContextMenuView {
    /** Open the menu for trades; closing it returns focus to `row` */
    readonly open: (results: readonly FilterResult[], position: MenuPosition, row: HTMLElement) => void;
}

/**
 * Create the menu. Its element is added to the page on first use.
 * @returns The menu's opener
 */
export function createContextMenuView(): ContextMenuView {
    const popup = createMenuPopup();

    function open(results: readonly FilterResult[], position: MenuPosition, row: HTMLElement): void {
        popup.open({
            position,
            label: 'Trade actions',
            restoreFocusTo: row,
            content: (close, signal) => {
                const copy = async (text: string, button: HTMLElement): Promise<void> => {
                    try {
                        await navigator.clipboard.writeText(text);
                        replaceContent(button, html`${extraIcon('check')}<span>Copied</span>`);
                    } catch {
                        replaceContent(button, html`${icon('close')}<span>Failed</span>`);
                    }
                    setTimeout(() => { if (!signal.aborted) { close(true); } }, CONTEXT_MENU.COPY_FEEDBACK_MS);
                };
                const onCopy = (text: string) => (event: Event): void => {
                    if (event.currentTarget instanceof HTMLElement) { void copy(text, event.currentTarget); }
                };

                const trades = results.map(result => result.trade);
                const suffix = results.length > 1 ? ` (${results.length} trades)` : '';
                // With several trades selected it is unclear which items to look up
                const wikiLinks = trades.length === 1 && trades[0] ? getTradeWikiLinks(trades[0]) : [];
                const copyButton = (kind: string, glyph: TemplateResult, caption: string, text: string): TemplateResult => {
                    const label = `Copy ${kind}${suffix}`;
                    return html`<button type="button" role="menuitem" class="context-menu-icon" data-copy=${kind} title=${label} aria-label=${label} @click=${onCopy(text)}>${glyph}<span>${caption}</span></button>`;
                };
                return html`
                    <div class="context-menu-heading" aria-hidden="true">Copy</div>
                    <div class="context-menu-actions" role="none">
                        ${copyButton('coordinates', icon('pin'), 'Location', formatCoordinatesList(trades))}
                        ${copyButton('chat message', extraIcon('chat'), 'Chat', formatChatMessages(results))}
                        ${copyButton('advertisement', extraIcon('megaphone'), 'Advert', formatAdvertisement(results))}
                    </div>
                    ${wikiLinks.length > 0 ? html`<div class="context-menu-heading" aria-hidden="true">Minecraft Wiki</div>` : nothing}
                    ${wikiLinks.map((link) => {
                        const label = `Open wiki: ${link.name}`;
                        return html`<a role="menuitem" data-wiki href=${link.url} target="_blank" rel="noopener noreferrer" title=${label} aria-label=${label} @click=${() => { close(false); }}>${extraIcon('book')}<span>${link.name}</span></a>`;
                    })}
                `;
            },
        });
    }

    return { open };
}
