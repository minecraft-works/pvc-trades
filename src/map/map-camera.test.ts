import { describe, expect, it } from 'vitest';

import { moveAsApp, onUserMove, reachableZoom, setViewAsApp } from './map-camera';

/**
 * A pixel point, as Leaflet's project() returns
 * @param x - Pixels across
 * @param y - Pixels down
 * @returns The point
 */
function point(x: number, y: number) {
    return { x, y, distanceTo: (other: { x: number; y: number }) => Math.hypot(x - other.x, y - other.y) };
}

/**
 * A map that fires zoomstart/movestart as Leaflet does when its view changes
 * @returns The map, with gestures to play the user
 */
function createFakeMap() {
    const listeners = new Map<string, Set<() => void>>();
    const fire = (type: string): void => { for (const listener of listeners.get(type) ?? []) { listener(); } };
    let view: { lat: number; lng: number; zoom: number } | undefined;
    const map = {
        options: { zoomSnap: 1 },
        setViews: 0,
        on(types: string, listener: () => void) {
            for (const type of types.split(' ')) { listeners.set(type, (listeners.get(type) ?? new Set()).add(listener)); }
            return map;
        },
        off(types: string, listener: () => void) {
            for (const type of types.split(' ')) { listeners.get(type)?.delete(listener); }
            return map;
        },
        getZoom: () => view?.zoom,
        getMinZoom: () => -3,
        getMaxZoom: () => 2,
        getCenter: () => {
            if (!view) { throw new Error('Set map center and zoom first'); }
            return { lat: view.lat, lng: view.lng };
        },
        // CRS.Simple: 2^zoom pixels a unit
        project: (latLng: [number, number] | { lat: number; lng: number }, zoom: number) => {
            const [lat, lng] = Array.isArray(latLng) ? latLng : [latLng.lat, latLng.lng];
            const scale = 2 ** zoom;
            return point(lng * scale, -lat * scale);
        },
        setView(center: [number, number], zoom: number) {
            map.setViews++;
            if (view?.zoom !== zoom) { fire('zoomstart'); }
            fire('movestart');
            view = { lat: center[0], lng: center[1], zoom };
            return map;
        },
        /** What a gesture does: Leaflet's handlers move the map themselves */
        userZoom() { fire('zoomstart'); fire('movestart'); },
        userDrag() { fire('movestart'); },
    };
    return map;
}

type FakeMap = ReturnType<typeof createFakeMap>;
const asMap = (map: FakeMap): Parameters<typeof setViewAsApp>[0] => map as unknown as Parameters<typeof setViewAsApp>[0];

describe('onUserMove', () => {
    it('hears a drag and a zoom of any kind, but not the moves the app makes', () => {
        const map = createFakeMap();
        let heard = 0;
        onUserMove(map as unknown as Parameters<typeof onUserMove>[0], () => { heard++; });

        moveAsApp(map, () => map.setView([10, 10], 1));
        setViewAsApp(asMap(map), [20, 20], 2);
        expect(heard).toBe(0);

        map.userDrag();
        expect(heard).toBe(1);
        map.userZoom();
        expect(heard).toBeGreaterThan(1);
    });

    it('still hears the user after an app move that failed, or nested ones', () => {
        const map = createFakeMap();
        let heard = 0;
        onUserMove(map as unknown as Parameters<typeof onUserMove>[0], () => { heard++; });

        expect(() => moveAsApp(map, () => { throw new Error('no view'); })).toThrow('no view');
        moveAsApp(map, () => moveAsApp(map, () => map.setView([1, 1], 0)));
        expect(heard).toBe(0);
        map.userDrag();
        expect(heard).toBe(1);
    });

    it('stops listening when told', () => {
        const map = createFakeMap();
        let heard = 0;
        const stop = onUserMove(map as unknown as Parameters<typeof onUserMove>[0], () => { heard++; });
        stop();
        map.userDrag();
        expect(heard).toBe(0);
    });
});

describe('setViewAsApp', () => {
    it('sets a map without a view, then only views that differ to the pixel', () => {
        const map = createFakeMap();
        setViewAsApp(asMap(map), [100, 100], 1.4);
        expect(map.getZoom()).toBe(1);
        expect(map.setViews).toBe(1);

        // The same view: a zoom that snaps to the one shown, a centre within half a pixel
        setViewAsApp(asMap(map), [100.1, 100.1], 0.6);
        expect(map.setViews).toBe(1);

        setViewAsApp(asMap(map), [101, 100], 1);
        expect(map.setViews).toBe(2);
        setViewAsApp(asMap(map), [101, 100], 2);
        expect(map.setViews).toBe(3);
    });
});

describe('reachableZoom', () => {
    it('snaps to the zoom steps and keeps within the limits', () => {
        const map = createFakeMap();
        expect(reachableZoom(map, 1.6)).toBe(2);
        expect(reachableZoom(map, 7)).toBe(2);
        expect(reachableZoom(map, -9)).toBe(-3);
        expect(reachableZoom({ ...map, options: { zoomSnap: 0 } }, 1.37)).toBe(1.37);
        expect(reachableZoom({ ...map, options: { zoomSnap: 0.5 } }, 1.3)).toBe(1.5);
    });
});
