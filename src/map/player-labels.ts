/**
 * Where player names go on the shop map.
 *
 * Names next to players on the map avoid each other; players off the round
 * map sit on its rim, spread apart so their names don't overlap, and only
 * the nearest are named when the map is small.
 *
 * @module map/player-labels
 */

/** Axis-aligned bounding rectangle for label collision detection */
export interface LabelRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** Possible label placement positions */
export type LabelPosition = 'right' | 'left' | 'top' | 'bottom';

/** Label layout result for a single player marker */
export interface LabelLayout {
    /** Player name (used as stable key) */
    name: string;
    /** Chosen CSS class ('' for right/default, 'label-left', 'label-top', 'label-bottom') */
    cssClass: string;
    /** The bounding rect occupied by this label placement */
    rect: LabelRect;
}

// ============================================================================
// Label Collision Avoidance
// ============================================================================

/** Approximate label dimensions (matches CSS: font-size 0.65rem, padding 1px 4px) */
const LABEL_CHAR_WIDTH = 6;
const LABEL_HEIGHT = 14;
const LABEL_PAD_X = 8;    // padding + gap from dot
const LABEL_OFFSET = 16;  // offset from marker centre (matches CSS `left: 16px`)
const MARKER_RADIUS = 6;  // half of 12px marker dot

/**
 * Estimate the pixel width of a player name label.
 * Uses a fixed character width since the font is monospace.
 *
 * @param name - Player name text
 * @returns Estimated label width in pixels (capped at CSS max-width 80px)
 */
export function estimateLabelWidth(name: string): number {
    return Math.min(name.length * LABEL_CHAR_WIDTH + LABEL_PAD_X, 80);
}

/**
 * Compute the bounding rectangle for a label at a given position relative to its marker.
 *
 * @param markerX - Screen X of the marker centre
 * @param markerY - Screen Y of the marker centre
 * @param labelWidth - Estimated label width in pixels
 * @param position - Which side of the marker the label sits on
 * @returns The label bounding rectangle in screen coordinates
 */
export function getLabelRect(markerX: number, markerY: number, labelWidth: number, position: LabelPosition): LabelRect {
    const halfH = LABEL_HEIGHT / 2;
    switch (position) {
        case 'right': {
            return { x: markerX + LABEL_OFFSET, y: markerY - halfH, width: labelWidth, height: LABEL_HEIGHT };
        }
        case 'left': {
            return { x: markerX - LABEL_OFFSET - labelWidth, y: markerY - halfH, width: labelWidth, height: LABEL_HEIGHT };
        }
        case 'top': {
            return { x: markerX - labelWidth / 2, y: markerY - MARKER_RADIUS - 4 - LABEL_HEIGHT, width: labelWidth, height: LABEL_HEIGHT };
        }
        case 'bottom': {
            return { x: markerX - labelWidth / 2, y: markerY + MARKER_RADIUS + 4, width: labelWidth, height: LABEL_HEIGHT };
        }
    }
}

/**
 * Check whether two rectangles overlap.
 *
 * @param a - First rectangle
 * @param b - Second rectangle
 * @returns True if the rectangles intersect
 */
export function rectsOverlap(a: LabelRect, b: LabelRect): boolean {
    return a.x < b.x + b.width && a.x + a.width > b.x
        && a.y < b.y + b.height && a.y + a.height > b.y;
}

/** The four candidate positions tried in priority order */
const CANDIDATE_POSITIONS: LabelPosition[] = ['right', 'left', 'top', 'bottom'];

/**
 * Map a LabelPosition to the CSS class applied to `.player-name`.
 *
 * @param position - The chosen label position
 * @returns CSS class string (empty string for the default 'right' position)
 */
export function positionToCssClass(position: LabelPosition): string {
    switch (position) {
        case 'right': { return ''; }
        case 'left':  { return 'label-left'; }
        case 'top':   { return 'label-top'; }
        case 'bottom': { return 'label-bottom'; }
    }
}

/**
 * Resolve label positions for a set of player markers using greedy collision avoidance.
 *
 * Players are processed in the order given (caller should sort by priority — e.g.
 * navigating player first, then alphabetical). Each label tries positions in order
 * right → left → top → bottom, picking the first that doesn't overlap any
 * already-placed label. If all overlap, falls back to 'right' (the default).
 *
 * @param markers - Array of { name, screenX, screenY } for each player marker
 * @returns Array of LabelLayout with chosen CSS class and occupied rectangle
 */
export function resolvePlayerLabelPositions(
    markers: readonly { name: string; screenX: number; screenY: number }[]
): LabelLayout[] {
    const placed: LabelLayout[] = [];

    for (const marker of markers) {
        const labelWidth = estimateLabelWidth(marker.name);
        let chosenPosition: LabelPosition = 'right';
        let chosenRect = getLabelRect(marker.screenX, marker.screenY, labelWidth, 'right');

        for (const candidate of CANDIDATE_POSITIONS) {
            const candidateRect = getLabelRect(marker.screenX, marker.screenY, labelWidth, candidate);
            const overlaps = placed.some(p => rectsOverlap(candidateRect, p.rect));
            if (!overlaps) {
                chosenPosition = candidate;
                chosenRect = candidateRect;
                break;
            }
        }

        placed.push({
            name: marker.name,
            cssClass: positionToCssClass(chosenPosition),
            rect: chosenRect,
        });
    }

    return placed;
}

/** An edge marker's name: horizontal from the left and right edges, vertical from the top and bottom */
const EDGE_LABELS = {
    left: { degrees: 0, flipped: false },
    right: { degrees: 0, flipped: true },
    top: { degrees: 90, flipped: false },
    bottom: { degrees: 90, flipped: true },
} as const;

/**
 * Rotation for an edge marker's name so it runs into the map along the edge's
 * inward direction: horizontal on the left and right edges, vertical (read
 * top to bottom) on the top and bottom. A name that would start outside the
 * map (the right and bottom edges) ends at the marker instead.
 *
 * @param angle - Marker angle in radians (0 = right, π/2 = top, as atan2 of map coords)
 * @param half - Half the width and height of the rectangle the markers stand on
 * @returns CSS rotation in degrees and whether the label ends at the marker
 *
 * @example
 * getEdgeLabelRotation(Math.PI, { x: 200, y: 100 })   // left edge: { degrees: 0, flipped: false } (text runs right)
 * getEdgeLabelRotation(Math.PI / 4, { x: 200, y: 100 }) // top edge: { degrees: 90, flipped: false } (text runs down)
 */
export function getEdgeLabelRotation(angle: number, half: HalfSize): { readonly degrees: number; readonly flipped: boolean } {
    const point = rimPoint(angle, half);
    // The edge it meets: the side whose half it reaches first
    const onSide = Math.abs(point.x) * half.y >= Math.abs(point.y) * half.x;
    if (onSide) { return point.x < 0 ? EDGE_LABELS.left : EDGE_LABELS.right; }
    return point.y < 0 ? EDGE_LABELS.top : EDGE_LABELS.bottom;
}

interface AngleEntry {
    readonly index: number;
    readonly angle: number;
}

/**
 * Order angles starting just after the widest gap, unwrapped to increase
 * monotonically, so the circle can be treated as a line.
 * @param angles - Angles in radians
 * @returns Entries with their input index, ascending
 */
function cutAtWidestGap(angles: readonly number[]): AngleEntry[] {
    const fullTurn = 2 * Math.PI;
    const sorted = angles
        .map((angle, index) => ({ index, angle: ((angle % fullTurn) + fullTurn) % fullTurn }))
        .toSorted((a, b) => a.angle - b.angle);
    let widest = -1;
    let start = 0;
    for (const [position, entry] of sorted.entries()) {
        const next = sorted[(position + 1) % sorted.length] ?? entry;
        const gap = (next.angle - entry.angle + fullTurn) % fullTurn;
        if (gap > widest) { widest = gap; start = (position + 1) % sorted.length; }
    }
    const ordered = [...sorted.slice(start), ...sorted.slice(0, start)];
    const first = ordered[0]?.angle ?? 0;
    return ordered.map(entry => ({ index: entry.index, angle: entry.angle < first ? entry.angle + fullTurn : entry.angle }));
}

/**
 * Merge neighbours into evenly spaced groups until no two groups overlap
 * @param line - Ascending angles
 * @param minSeparation - Spacing inside a group
 * @returns Groups with their centre and size, in order
 */
function groupCrowdedAngles(line: readonly AngleEntry[], minSeparation: number): { center: number; count: number }[] {
    const groups: { center: number; count: number }[] = [];
    const halfSpan = (group: { count: number }): number => ((group.count - 1) / 2) * minSeparation;
    const overlaps = (previous: { center: number; count: number } | undefined, last: { center: number; count: number } | undefined): boolean =>
        previous !== undefined && last !== undefined
        && (last.center - halfSpan(last)) - (previous.center + halfSpan(previous)) < minSeparation;

    for (const entry of line) {
        groups.push({ center: entry.angle, count: 1 });
        while (overlaps(groups.at(-2), groups.at(-1))) {
            const [previous, last] = groups.splice(-2, 2);
            if (!previous || !last) { break; }
            const count = previous.count + last.count;
            groups.push({ center: (previous.center * previous.count + last.center * last.count) / count, count });
        }
    }
    return groups;
}

/**
 * Nudge marker angles apart so neighbours are at least `minSeparation`
 * radians apart, keeping each crowded group centred where it was. The circle
 * is cut at its widest gap, so groups never wrap into each other.
 *
 * @param angles - Marker angles in radians
 * @param minSeparation - Smallest allowed gap in radians (label height ÷ radius)
 * @returns Adjusted angles in the same order as the input
 *
 * @example
 * spreadAngles([0, 0, 0], 0.1) // [-0.1, 0, 0.1] (in some order)
 */
export function spreadAngles(angles: readonly number[], minSeparation: number): number[] {
    if (angles.length < 2) { return [...angles]; }
    const line = cutAtWidestGap(angles);
    const result = [...angles];
    let position = 0;
    for (const group of groupCrowdedAngles(line, minSeparation)) {
        for (let member = 0; member < group.count; member++) {
            const entry = line[position++];
            if (entry) { result[entry.index] = group.center + (member - (group.count - 1) / 2) * minSeparation; }
        }
    }
    return result;
}

/** Share of the round map that rim names may cover */
const RIM_NAME_COVERAGE = 0.1;
/** Area of one rim name at most (CSS max-width 80px × label height) */
const RIM_NAME_AREA_PX = 80 * LABEL_HEIGHT;

/**
 * Which rim markers show their name. Names run into the map, so a small
 * (phone) map names only the nearest players and shows the rest as dots;
 * a large map has room for every name.
 *
 * @param distances - Distance of each off-map player from the map centre
 * @param mapRadiusPx - Radius of the round map in pixels
 * @returns Whether each player is named, in input order
 *
 * @example
 * pickNamedRimMarkers([300, 100, 200], 100) // budget 2: [false, true, true]
 */
export function pickNamedRimMarkers(distances: readonly number[], mapRadiusPx: number): boolean[] {
    const budget = Math.floor(RIM_NAME_COVERAGE * Math.PI * mapRadiusPx ** 2 / RIM_NAME_AREA_PX);
    const named = distances.map(() => false);
    const nearestFirst = distances
        .map((distance, index) => ({ distance, index }))
        .toSorted((a, b) => a.distance - b.distance);
    for (const { index } of nearestFirst.slice(0, budget)) { named[index] = true; }
    return named;
}

/**
 * Spread a subset of rim angles apart, leaving the others as they are
 * @param target - Angles to write the spread ones into
 * @param angles - Original angles
 * @param include - Which angles belong to the subset
 * @param minSeparation - Smallest gap in radians
 */
function spreadWhere(target: number[], angles: readonly number[], include: readonly boolean[], minSeparation: number): void {
    const indexes = angles.flatMap((_angle, index) => (include[index] ? [index] : []));
    const spread = spreadAngles(indexes.map(index => angles[index] ?? 0), minSeparation);
    for (const [position, index] of indexes.entries()) {
        target[index] = spread[position] ?? target[index] ?? 0;
    }
}

/**
 * Spread the rim markers apart: named ones among themselves, unnamed dots
 * among themselves, each by its own gap.
 * @param angles - Marker angles in radians
 * @param named - Whether each marker shows its name
 * @param gaps - Smallest gap in radians between names and between dots
 * @param gaps.named - Between named markers
 * @param gaps.dot - Between unnamed dots
 * @returns Adjusted angles in the same order as the input
 */
export function spreadRimAngles(angles: readonly number[], named: readonly boolean[], gaps: { readonly named: number; readonly dot: number }): number[] {
    const spread = [...angles];
    spreadWhere(spread, angles, named, gaps.named);
    spreadWhere(spread, angles, named.map(isNamed => !isNamed), gaps.dot);
    return spread;
}

/** A position in map units (CRS.Simple: lat is -z, lng is x) */
export interface MapPoint {
    readonly lat: number;
    readonly lng: number;
}

/** Things on the map, and those off it with the direction from its centre */
export interface RimSplit<T> {
    readonly onMap: { readonly item: T; readonly coords: MapPoint }[];
    readonly onRim: { readonly item: T; readonly coords: MapPoint; readonly angle: number }[];
}

/** Half the map's width and height */
export interface HalfSize {
    readonly x: number;
    readonly y: number;
}

/**
 * Split things into those on the map and those on its rim (off the map).
 * @param items - Things with a position
 * @param coordsOf - Where each one is
 * @param center - The map's centre
 * @param half - Half the map's width and height, in map units
 * @returns The ones within the map, and the others with their angle (radians, counter-clockwise from east)
 *
 * @example
 * splitAtRim([{ lat: 0, lng: 5 }], point => point, { lat: 0, lng: 0 }, { x: 2, y: 2 }).onRim[0].angle // 0
 */
export function splitAtRim<T>(items: Iterable<T>, coordsOf: (item: T) => MapPoint, center: MapPoint, half: HalfSize): RimSplit<T> {
    const split: { onMap: RimSplit<T>['onMap']; onRim: RimSplit<T>['onRim'] } = { onMap: [], onRim: [] };
    for (const item of items) {
        const coords = coordsOf(item);
        const dLat = coords.lat - center.lat;
        const dLng = coords.lng - center.lng;
        if (Math.abs(dLng) <= half.x && Math.abs(dLat) <= half.y) {
            split.onMap.push({ item, coords });
        } else {
            split.onRim.push({ item, coords, angle: Math.atan2(dLat, dLng) });
        }
    }
    return split;
}

/**
 * Where a direction from the map's centre meets its edge
 * @param angle - Direction in radians (0 = right, π/2 = up)
 * @param half - Half the map's width and height, in pixels
 * @returns The offset from the centre in pixels (y grows downward, as on screen)
 *
 * @example
 * rimPoint(Math.PI / 2, { x: 200, y: 100 }) // { x: 0, y: -100 }
 */
export function rimPoint(angle: number, half: HalfSize): { readonly x: number; readonly y: number } {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const reach = Math.min(cos === 0 ? Infinity : half.x / Math.abs(cos), sin === 0 ? Infinity : half.y / Math.abs(sin));
    return { x: cos * reach, y: -sin * reach };
}
