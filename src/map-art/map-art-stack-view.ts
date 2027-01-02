/**
 * Stacks of near copies on the Map Art page (ADR-049 section 17): a stacked
 * photo's ×N badge, and in arrange mode what a trusted player fixes by hand:
 * Stack (the picked photos are one picture), Unstack (a stack's photos are
 * different pictures: each stands alone) and Automatic (back to the stacks
 * the near copies make). Lazy, with the page.
 *
 * @module map-art/map-art-stack-view
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { MAP_ART_APART } from '../contracts/map-art-reports.js';
import { showToast } from '../rendering/toast.js';
import { describeOutcome, newGroupId, stackByHand } from './map-art-arrange-api.js';
import type { GalleryPicture } from './map-art-index.js';
import { stackOf } from './map-art-stacks.js';

/** What changing the stacks needs from the page */
export interface StackEditContext {
    /** The history Worker */
    readonly historyUrl: string;
    /** The photos picked in arrange mode */
    readonly picked: () => readonly GalleryPicture[];
    /** Draws the page again after a change, revealing the photo that changed */
    readonly refresh: (savedKey?: string) => void;
}

/**
 * Stack photos (each with the copies behind it), set them apart, or give them back to the automatic stacks
 * @param context - The page
 * @param pictures - The photos
 * @param change - Where they go, and what to tell once done
 * @param change.to - A stack, `apart`, or undefined for automatic
 * @param change.done - The message
 */
async function restack(context: StackEditContext, pictures: readonly GalleryPicture[], change: { readonly to: string | undefined; readonly done: string }): Promise<void> {
    const photos = [...new Set(pictures.flatMap(picture => stackOf(picture).map(({ hash }) => hash)))];
    const outcome = await stackByHand(context.historyUrl, photos, change.to);
    if (outcome !== 'done') {
        showToast({ message: describeOutcome(outcome), tone: 'alert' });
        return;
    }
    showToast({ message: change.done });
    context.refresh(pictures[0]?.hash);
}

/**
 * How many photos a stack holds
 * @param picture - Its front photo
 * @returns 1 for a photo alone
 */
export function stackSize(picture: GalleryPicture): number {
    return 1 + (picture.stack?.copies.length ?? 0);
}

/**
 * A stacked photo's badge: how many near copies it holds
 * @param picture - The photo
 * @returns Template, or nothing for a photo alone
 */
export function stackBadgeTemplate(picture: GalleryPicture): TemplateResult | typeof nothing {
    const size = stackSize(picture);
    if (size < 2) { return nothing; }
    return html`<span class="map-art-photo-copies" aria-hidden="true" title="${size} near copies: open it to see each">\u00D7${size}</span>`;
}

/**
 * A stack's buttons in arrange mode: Unstack, and Automatic for one stacked or set apart by hand
 * @param picture - The photo
 * @param context - The page
 * @returns Template, or nothing for a photo the near copies left alone
 */
export function stackEditTemplate(picture: GalleryPicture, context: StackEditContext): TemplateResult | typeof nothing {
    const { stack } = picture;
    if (!stack) { return nothing; }
    const unstack = stack.copies.length === 0 ? nothing : html`<button type="button" class="dialog-button map-art-stack-unstack"
        title="These are different pictures: show each on its own"
        @click=${() => { void restack(context, [picture], { to: MAP_ART_APART, done: 'Unstacked: each picture shows on its own.' }); }}>Unstack</button>`;
    const automatic = stack.byHand ? html`<button type="button" class="dialog-button map-art-stack-auto"
        title="Let the near copies stack these pictures again"
        @click=${() => { void restack(context, [picture], { to: undefined, done: 'Stacked by their near copies again.' }); }}>Automatic</button>` : nothing;
    return html`<span class="map-art-stack-edit">${unstack}${automatic}</span>`;
}

/**
 * The arrange bar's Stack: the picked photos are one picture
 * @param context - The page
 * @returns Template
 */
export function stackBarTemplate(context: StackEditContext): TemplateResult {
    const picked = context.picked();
    const done = `Stacked ${String(picked.length)} pictures.`;
    return html`<button type="button" class="dialog-button map-art-stack-go" ?disabled=${picked.length < 2} title="The picked pictures are the same picture: stack them"
        @click=${() => { void restack(context, picked, { to: newGroupId(), done }); }}>Stack</button>`;
}
