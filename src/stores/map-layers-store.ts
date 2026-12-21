/**
 * The Map view's layers (map/map-layers.ts), kept in localStorage so the map
 * shows the same next time on this device; not synced. Lazy, with the maps:
 * so its key lives here, not in constants/storage-keys.ts (the initial
 * bundle).
 *
 * @module stores/map-layers-store
 */

import { DEFAULT_MAP_LAYERS, type MapLayers, parseMapLayers } from '../map/map-layers.js';

/** The layers in localStorage */
export const MAP_LAYERS_KEY = 'shop-trades-map-layers';

/** The Map view's layers, read once and kept as set */
class MapLayersStore {
    private layers: MapLayers | undefined;
    private readonly listeners: (() => void)[] = [];

    /**
     * The layers: as stored, or players and shops
     * @returns Them
     */
    get(): MapLayers {
        this.layers ??= this.read();
        return this.layers;
    }

    /**
     * Change the layers, keep them, and tell the listeners
     * @param layers - The new layers
     */
    set(layers: MapLayers): void {
        this.layers = layers;
        try {
            localStorage.setItem(MAP_LAYERS_KEY, JSON.stringify(layers));
        } catch {
            // Storage unavailable: they hold for this visit
        }
        for (const listener of this.listeners) { listener(); }
    }

    /**
     * Register a callback for every change
     * @param listener - Called after it
     */
    onChange(listener: () => void): void {
        this.listeners.push(listener);
    }

    /**
     * Read the stored layers
     * @returns Them, or the defaults
     */
    private read(): MapLayers {
        try {
            const stored = localStorage.getItem(MAP_LAYERS_KEY);
            return stored === null ? DEFAULT_MAP_LAYERS : parseMapLayers(JSON.parse(stored));
        } catch {
            return DEFAULT_MAP_LAYERS;
        }
    }
}

/** Singleton map layers store */
export const mapLayersStore = new MapLayersStore();
