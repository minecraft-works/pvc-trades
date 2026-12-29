/**
 * The Map view's Layers menu (ADR-058 §2a): a button on the map that opens a
 * panel of what the map shows, each on or off apart: Players, Player shops, Admin shops, and a
 * layer for each gallery view (Collectables, Art) with its choice: In shops,
 * Placed or All (a choice turns its layer on). Only on the Map view: a map
 * opened as a modal shows what it was opened for. Escape, the button again
 * or a press outside close it. Lazy, with the maps.
 *
 * @module map/map-layers-view
 */

import { html, type TemplateResult } from 'lit-html';

import { giveFocusBack } from '../rendering/focus-back.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { renderTemplate } from '../rendering/render.js';
import { segmentedTemplate } from '../rendering/segmented-view.js';
import { mapLayersStore } from '../stores/map-layers-store.js';
import { SHOW_OPTIONS } from '../views/gallery-filter.js';
import { galleryLayer, type MapLayers, type MapViewMode, withGalleryLayer } from './map-layers.js';

/** Single vs Double (side-by-side) view mode choices shown in the Layers panel */
const VIEW_MODE_OPTIONS: readonly { readonly value: MapViewMode; readonly label: string }[] = [
    { value: 'single', label: 'Single' },
    { value: 'double', label: 'Double' },
];

/** What the Layers menu needs from the app */
export interface LayersMenuDependencies {
    /** The gallery views with a layer, in the tabs' order, by their tab's name */
    readonly galleries: () => readonly { readonly id: string; readonly label: string }[];
    /** Show the layers as they are now on the map, in place: it keeps where it looks */
    readonly redraw: () => void;
    /** Fit the map to everything it shows (choosing layers never moves it) */
    readonly fit: () => void;
}

/** Whether the panel is open; it stays so while the map shows the layers chosen */
let open = false;

/** Ends the listener that closes the panel on a press outside it */
let outside: AbortController | undefined;

/**
 * A layer's switch
 * @param label - Its name
 * @param on - Whether it shows
 * @param turn - Turn it on or off
 * @param dot - Optional subtle dot class indicating map marker colour
 * @returns Template
 */
function switchTemplate(label: string, on: boolean, turn: (on: boolean) => void, dot?: 'player' | 'admin'): TemplateResult {
    const change = (event: Event): void => {
        if (event.currentTarget instanceof HTMLInputElement) { turn(event.currentTarget.checked); }
    };
    const dotClass = dot === undefined ? '' : `map-layer-dot map-layer-dot--${dot}`;
    const dotElement = dot === undefined ? '' : html`<span class=${dotClass} aria-hidden="true"></span>`;
    return html`<label class="map-layer"><input type="checkbox" .checked=${on} @change=${change}><span>${label}</span>${dotElement}</label>`;
}

/**
 * The panel's layers
 * @param layers - The layers chosen
 * @param deps - The galleries
 * @param act - Choose other layers; fit the map to what it shows
 * @param act.set - Choose other layers
 * @param act.fit - Fit the map to what it shows
 * @returns Template
 */
function panelTemplate(layers: MapLayers, deps: LayersMenuDependencies, act: { readonly set: (layers: MapLayers) => void; readonly fit: () => void }): TemplateResult {
    const { set } = act;
    return html`
        <div class="map-layer-view">
            <span class="map-layer-heading">View</span>
            ${segmentedTemplate({ label: 'Map view mode', options: VIEW_MODE_OPTIONS, current: layers.viewMode, choose: (viewMode) => { set({ ...layers, viewMode }); } })}
        </div>
        ${switchTemplate('Players', layers.players, (on) => { set({ ...layers, players: on }); })}
        ${switchTemplate('Player shops', layers.shops, (on) => { set({ ...layers, shops: on }); }, 'player')}
        ${switchTemplate('Admin shops', layers.adminShops, (on) => { set({ ...layers, adminShops: on }); }, 'admin')}
        ${switchTemplate('Bookmarks', layers.bookmarks, (on) => { set({ ...layers, bookmarks: on }); })}
        ${deps.galleries().map(({ id, label }) => {
            const layer = galleryLayer(layers, id);
            return html`<div class="map-layer-gallery">
                ${switchTemplate(label, layer.on, (on) => { set(withGalleryLayer(layers, id, { on })); })}
                ${segmentedTemplate({ label: `Which ${label.toLowerCase()} the map shows`, options: SHOW_OPTIONS, current: layer.show, choose: (show) => { set(withGalleryLayer(layers, id, { show, on: true })); } })}
            </div>`;
        })}
        <button type="button" class="map-layers-fit" title="Zoom the map out to everything it shows" @click=${act.fit}>Show all</button>
    `;
}

/**
 * Draw the menu: its button, and its panel when open
 * @param host - The menu's element on the map
 * @param deps - The galleries and the map's redraw
 */
/**
 * Give the focus back to the menu's button once its panel closed
 * @param host - The menu's element
 */
function focusToggle(host: HTMLElement): void {
    const toggle = host.querySelector<HTMLElement>('.map-layers-toggle');
    if (toggle) { giveFocusBack(toggle); }
}

function draw(host: HTMLElement, deps: LayersMenuDependencies): void {
    const set = (layers: MapLayers): void => {
        mapLayersStore.set(layers);
        draw(host, deps);
        deps.redraw();
    };
    const fit = (): void => {
        // Closed, so the map shows: the focus back on its button
        setOpen(host, deps, false);
        focusToggle(host);
        deps.fit();
    };
    const toggle = (): void => { setOpen(host, deps, !open); };
    const onKey = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape' || !open) { return; }
        // The panel's, not the view's: Escape on the map otherwise leaves the Map view
        event.preventDefault();
        setOpen(host, deps, false);
        focusToggle(host);
    };
    renderTemplate(html`<button type="button" class="map-layers-toggle" aria-expanded=${open ? 'true' : 'false'} aria-controls="map-layers-panel"
            aria-label="Layers" title="Choose what the map shows" @click=${toggle} @keydown=${onKey}>${extraIcon('layers')}</button>
        <div id="map-layers-panel" class="map-layers-panel" role="group" aria-label="What the map shows" ?hidden=${!open} @keydown=${onKey}>
            ${open ? panelTemplate(mapLayersStore.get(), deps, { set, fit }) : ''}
        </div>`, host);
}

/**
 * Open or close the panel
 * @param host - The menu's element
 * @param deps - The galleries and the map's redraw
 * @param opened - Open it
 */
function setOpen(host: HTMLElement, deps: LayersMenuDependencies, opened: boolean): void {
    open = opened;
    outside?.abort();
    if (opened) {
        outside = new AbortController();
        document.addEventListener('pointerdown', (event) => {
            if (event.target instanceof Node && !host.contains(event.target)) { setOpen(host, deps, false); }
        }, { signal: outside.signal });
    }
    draw(host, deps);
}

/**
 * Show the Layers menu on the Map view's map, as the layers are now
 * @param host - The menu's element on the map
 * @param deps - The galleries and the map's redraw
 */
export function showLayersMenu(host: HTMLElement, deps: LayersMenuDependencies): void {
    host.hidden = false;
    draw(host, deps);
}

/**
 * Hide the Layers menu: a map opened as a modal shows what it was opened for
 * @param host - The menu's element
 */
export function hideLayersMenu(host: HTMLElement): void {
    host.hidden = true;
    open = false;
    outside?.abort();
}
