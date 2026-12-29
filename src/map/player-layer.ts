/**
 * Players on the shop map.
 *
 * Every player has one map marker and one rim marker (for when they are off
 * the map, just inside its edge, towards them) that live as long as the player is online. `update()` runs
 * every animation frame and only moves them, so nothing is rebuilt while
 * the map pans or players walk, which keeps the map smooth.
 *
 * @module map/player-layer
 */

import type * as L from 'leaflet';
import { html } from 'lit-html';

import { renderToElement } from '../rendering/render.js';
import { leaflet } from './leaflet.js';
import { getEdgeMarkerSize } from './map-math.js';
import { getEdgeLabelRotation, type HalfSize, pickNamedRimMarkers, resolvePlayerLabelPositions, rimPoint, type RimSplit, splitAtRim, spreadRimAngles } from './player-labels.js';
import type { Player } from './player-schema.js';

/** Height of a player name label */
const EDGE_LABEL_HEIGHT_PX = 15;
/** How far a rim name reaches into the map (CSS max-width 80px plus its 9px offset) */
const EDGE_LABEL_REACH_PX = 89;
/** Smallest gap between unnamed rim dots */
const EDGE_DOT_GAP_PX = 10;
/** Distance of the rim markers inside the map's edge */
const EDGE_INSET_PX = 10;
/** Minecraft yaw 0 faces south; the beam points up (north) at 0° */
const YAW_TO_BEAM_DEGREES = 180;

/** Options for {@link createPlayerLayer} */
export interface PlayerLayerOptions {
    readonly map: L.Map;
    /** Element that holds the rim markers (the map dialog) */
    readonly rim: HTMLElement;
    /** Where a player is now, in map coordinates (interpolated) */
    readonly getCoords: (player: Player) => L.LatLngLiteral;
    /** Where a player is looking (Minecraft yaw in degrees), if known */
    readonly getHeading?: (player: Player) => number | undefined;
    /** Stacking of player markers relative to other markers */
    readonly zIndexOffset: number;
}

/** Public API */
export interface PlayerLayer {
    /** Players in this world; adds and removes markers as players come and go */
    setPlayers: (players: readonly Player[]) => void;
    /** Move every marker to its player's current position (call each frame) */
    update: () => void;
    /** Highlight one player, or none */
    setSelected: (name: string | undefined) => void;
    /** Remove all markers */
    remove: () => void;
}

interface Entry {
    player: Player;
    readonly marker: L.Marker;
    readonly edge: HTMLElement;
    /** Label side class last applied, to avoid needless DOM writes */
    labelClass: string;
}

/** Where the map is on screen: the edge markers' geometry */
type RimGeometry = Omit<EdgeMarkerParameters, 'player' | 'angle' | 'playerCoords'> & {
    /** Half the map's width and height, in map units */
    readonly visibleHalf: HalfSize;
};

/** Where an edge marker for an off-map player goes */
interface EdgeMarkerParameters {
    player: {
        name: string;
    };
    angle: number;
    centerX: number;
    centerY: number;
    /** Half the width and height of the rectangle the rim markers stand on, in pixels */
    edge: HalfSize;
    visibleRadiusMapUnits: number;
    playerCoords: { lat: number; lng: number };
    mapCenter: { lat: number; lng: number };
}

/**
 * Move an edge marker to its place on the rim and point its name inward.
 * Positions are set with a transform, which the browser can update every
 * frame without re-laying out the page.
 *
 * @param edgeMarker - Element from {@link createEdgeMarker}
 * @param parameters - Edge marker configuration
 */
function updateEdgeMarker(edgeMarker: HTMLElement, parameters: EdgeMarkerParameters): void {
    const { angle, centerX, centerY, edge, visibleRadiusMapUnits, playerCoords, mapCenter } = parameters;
    const distance = Math.hypot(playerCoords.lng - mapCenter.lng, playerCoords.lat - mapCenter.lat);
    const size = getEdgeMarkerSize(distance, visibleRadiusMapUnits);

    const offset = rimPoint(angle, edge);
    const edgeX = (centerX + offset.x).toFixed(1);
    const edgeY = (centerY + offset.y).toFixed(1);
    edgeMarker.style.transform = `translate3d(${edgeX}px, ${edgeY}px, 0) translate(-50%, -50%)`;
    edgeMarker.style.width = `${size}px`;
    edgeMarker.style.height = `${size}px`;

    const nameLabel = edgeMarker.querySelector<HTMLElement>('.player-name');
    if (!nameLabel) { return; }
    const { degrees, flipped } = getEdgeLabelRotation(angle, edge);
    nameLabel.style.setProperty('--label-angle', `${degrees}deg`);
    nameLabel.classList.toggle('label-radial-end', flipped);
}

/**
 * Create an edge marker element for a player who is off-screen.
 * The marker appears at the edge of the visible map area, pointing toward the
 * player, with the name running inward toward the map centre.
 *
 * @param parameters - Edge marker configuration
 * @returns The created edge marker DOM element
 */
function createEdgeMarker(parameters: EdgeMarkerParameters): HTMLElement {
    const edgeMarker = document.createElement('div');
    edgeMarker.className = 'player-edge-marker';
    edgeMarker.title = parameters.player.name;

    const nameLabel = document.createElement('span');
    nameLabel.className = 'player-name label-radial';
    nameLabel.textContent = parameters.player.name;
    edgeMarker.append(nameLabel);

    updateEdgeMarker(edgeMarker, parameters);
    return edgeMarker;
}

/**
 * Show or hide an element without needless DOM writes
 * @param element - Element
 * @param visible - Whether it should be shown
 */
function setVisible(element: HTMLElement | undefined, visible: boolean): void {
    if (!element) { return; }
    const display = visible ? '' : 'none';
    if (element.style.display !== display) { element.style.display = display; }
}

/**
 * Create the markers of a player who came online: on the map, and on its rim
 * @param player - The player
 * @param layer - Layer of the map markers
 * @param rim - Element that holds the rim markers
 * @param zIndexOffset - Stacking of player markers relative to other markers
 * @returns The player's entry, both markers hidden until placed
 */
function createEntry(player: Player, layer: L.LayerGroup, rim: HTMLElement, zIndexOffset: number): Entry {
    const marker = leaflet().marker([0, 0], {
        icon: leaflet().divIcon({
            className: 'leaflet-player-marker leaflet-player-marker--no-heading',
            html: renderToElement(html`<span class="player-beam"></span><span class="player-dot"></span><span class="player-name">${player.name}</span>`),
            iconSize: [12, 12],
            iconAnchor: [6, 6],
        }),
        title: `Go to ${player.name}`,
        // A press selects a player (shop-map-players.ts); the map's markers are no tab stops, as the shops' dots aren't
        keyboard: false,
        zIndexOffset,
    }).addTo(layer);
    const markerElement = marker.getElement();
    if (markerElement) {
        markerElement.dataset['player'] = player.name;
        setVisible(markerElement, false);
    }
    // Player selection runs on pointerup; stop click from bubbling to map ground-deselect
    marker.on('click', (event) => { leaflet().DomEvent.stopPropagation(event); });

    const edge = createEdgeMarker({
        player, angle: 0, centerX: 0, centerY: 0, edge: { x: 0, y: 0 }, visibleRadiusMapUnits: 1,
        playerCoords: { lat: 0, lng: 0 }, mapCenter: { lat: 0, lng: 0 },
    });
    edge.title = `Go to ${player.name}`;
    edge.dataset['player'] = player.name;
    setVisible(edge, false);
    rim.append(edge);
    return { player, marker, edge, labelClass: '' };
}

/**
 * Show whether an entry's player is the selected one
 * @param entry - Player entry
 * @param selected - Name of the selected player, if any
 */
function applySelection(entry: Entry, selected: string | undefined): void {
    const isSelected = entry.player.name === selected;
    entry.marker.getElement()?.classList.toggle('is-selected', isSelected);
    entry.edge.classList.toggle('is-selected', isSelected);
}

/**
 * Show the players on the map at their place, names placed so they don't overlap
 * @param map - Leaflet map
 * @param onMap - Players on the map and where they are
 * @param getHeading - Optional lookup for a player's yaw heading in degrees
 */
function placeOnMap(map: L.Map, onMap: RimSplit<Entry>['onMap'], getHeading?: (player: Player) => number | undefined): void {
    const layouts = resolvePlayerLabelPositions(onMap.map(({ item, coords }) => {
        const point = map.latLngToContainerPoint(coords);
        return { name: item.player.name, screenX: point.x, screenY: point.y };
    }));
    for (const [index, { item: entry, coords }] of onMap.entries()) {
        entry.marker.setLatLng(coords);
        const element = entry.marker.getElement();
        setVisible(element, true);
        setVisible(entry.edge, false);
        if (element) {
            const yaw = getHeading?.(entry.player);
            element.classList.toggle('leaflet-player-marker--no-heading', yaw === undefined);
            if (yaw !== undefined) {
                element.style.setProperty('--heading', `${(yaw + YAW_TO_BEAM_DEGREES).toFixed(1)}deg`);
            }
        }
        const labelClass = layouts[index]?.cssClass ?? '';
        if (labelClass !== entry.labelClass) {
            entry.labelClass = labelClass;
            const label = element?.querySelector('.player-name');
            if (label) { label.className = labelClass ? `player-name ${labelClass}` : 'player-name'; }
        }
    }
}

/**
 * Show the players off the map on its rim, the nearest (and the selected one) named
 * @param onRim - Players off the map, where they are and in which direction
 * @param geometry - Where the map is
 * @param selected - Name of the selected player, if any
 */
function placeOnRim(onRim: RimSplit<Entry>['onRim'], geometry: RimGeometry, selected: string | undefined): void {
    const { mapCenter, edge } = geometry;
    // The rim's nearest point to the centre: the spacing holds there, and spreads wider towards the corners
    const nearest = Math.min(edge.x, edge.y);
    const named = pickNamedRimMarkers(
        onRim.map(({ coords }) => Math.hypot(coords.lat - mapCenter.lat, coords.lng - mapCenter.lng)),
        nearest,
    ).map((isNamed, index) => isNamed || onRim[index]?.item.player.name === selected);
    // Names point inward, so neighbours converge: named markers are spread so their
    // names are a label height apart at their inner end; unnamed dots by a dot
    const innerRadius = Math.max(nearest - EDGE_LABEL_REACH_PX, nearest / 2);
    const spread = spreadRimAngles(onRim.map(entry => entry.angle), named, { named: EDGE_LABEL_HEIGHT_PX / innerRadius, dot: EDGE_DOT_GAP_PX / nearest });
    for (const [index, { item: entry, coords, angle }] of onRim.entries()) {
        setVisible(entry.marker.getElement(), false);
        updateEdgeMarker(entry.edge, { ...geometry, player: entry.player, angle: spread[index] ?? angle, playerCoords: coords });
        const unnamed = !named[index];
        if (entry.edge.classList.contains('is-unnamed') !== unnamed) { entry.edge.classList.toggle('is-unnamed', unnamed); }
        setVisible(entry.edge, true);
    }
}

/**
 * Where the map is now
 * @param map - Leaflet map
 * @returns Its centre, size and rim on screen and in map units
 */
function measureRim(map: L.Map): RimGeometry {
    const size = map.getSize();
    // CRS.Simple: one map unit is 2^zoom pixels
    const scale = 2 ** map.getZoom();
    const visibleHalf = { x: size.x / 2 / scale, y: size.y / 2 / scale };
    return {
        visibleHalf,
        visibleRadiusMapUnits: Math.min(visibleHalf.x, visibleHalf.y),
        centerX: size.x / 2,
        centerY: size.y / 2,
        edge: { x: Math.max(0, size.x / 2 - EDGE_INSET_PX), y: Math.max(0, size.y / 2 - EDGE_INSET_PX) },
        mapCenter: map.getCenter(),
    };
}

/**
 * Create the player layer of a shop map.
 * @param options - Map, rim container and position lookup
 * @returns Player layer
 */
export function createPlayerLayer(options: PlayerLayerOptions): PlayerLayer {
    const { map, rim, getCoords, getHeading, zIndexOffset } = options;
    const layer = leaflet().layerGroup().addTo(map);
    const entries = new Map<string, Entry>();
    let selected: string | undefined;

    function setPlayers(players: readonly Player[]): void {
        const names = new Set(players.map(player => player.name));
        for (const [name, entry] of entries) {
            if (names.has(name)) { continue; }
            entry.marker.remove();
            entry.edge.remove();
            entries.delete(name);
        }
        for (const player of players) {
            const entry = entries.get(player.name);
            if (entry) {
                entry.player = player;
            } else {
                const created = createEntry(player, layer, rim, zIndexOffset);
                applySelection(created, selected);
                entries.set(player.name, created);
            }
        }
    }

    return {
        setPlayers,
        update() {
            const geometry = measureRim(map);
            const { onMap, onRim } = splitAtRim(entries.values(), entry => getCoords(entry.player), geometry.mapCenter, geometry.visibleHalf);
            placeOnMap(map, onMap, getHeading);
            placeOnRim(onRim, geometry, selected);
        },
        setSelected(name) {
            selected = name;
            for (const entry of entries.values()) { applySelection(entry, selected); }
        },
        remove() {
            for (const entry of entries.values()) { entry.edge.remove(); }
            entries.clear();
            layer.remove();
        },
    };
}
