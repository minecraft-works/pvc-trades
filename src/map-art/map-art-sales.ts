/**
 * What a map art picture's tag (and the viewer's "N trades →") does (ADR-058
 * section 2): the Trades view with the picture filter, the trades that sell
 * the picture whatever their item is called, and how many there are; and\n * which trades sell a picture, for the search's picture filter. Pure.
 *
 * @module map-art/map-art-sales
 */

import type { MapArtIndex } from '../contracts/map-art-index.js';
import type { PictureFilter } from '../search/scope.js';
import type { Trade } from '../types.js';
import { buildGallery, findMapArt, type GalleryPicture, type MapArtLookup, photoMaps } from './map-art-index.js';

/** A picture's trades, as its tag lists them */
export interface PictureSearch {
    readonly picture: PictureFilter;
    /** How many trades the search lists: those that sell it with stock */
    readonly count: number;
}

/**
 * How many trades with stock sell each picture (the search lists no other)
 * @param pictures - The pictures, with their sales over every trade (hidden shops left out)
 * @returns The counts by picture hash (or a larger picture's key)
 */
export function countSales(pictures: readonly GalleryPicture[]): ReadonlyMap<string, number> {
    return new Map(pictures.map(picture => [picture.hash, picture.sales.filter(trade => trade.stock > 0).length]));
}

/**
 * The search that lists a picture's trades
 * @param picture - The picture
 * @param counts - The trades with stock that sell each picture
 * @returns The search, or undefined when no shop has it in stock
 */
export function pictureSearch(picture: Pick<GalleryPicture, 'hash' | 'name'>, counts: ReadonlyMap<string, number>): PictureSearch | undefined {
    const count = counts.get(picture.hash) ?? 0;
    return count > 0 ? { picture: { key: picture.hash, name: picture.name.trim() || 'Unnamed map' }, count } : undefined;
}

/**
 * How many trades a picture's search lists, in words
 * @param search - The search
 * @returns e.g. "2 trades"
 */
export function describeSales(search: Pick<PictureSearch, 'count'>): string {
    return `${String(search.count)} ${search.count === 1 ? 'trade' : 'trades'}`;
}

/**
 * Whether a trade sells a picture: any of the maps it gives is one of the
 * picture's (a larger picture: any of its maps), as the Map Art view counts
 * its sales
 * @param lookup - The index's lookup
 * @param index - The index, for a larger picture's maps
 * @returns The check, its pictures' maps kept per key
 */
export function createSellsCheck(lookup: MapArtLookup, index: Readonly<MapArtIndex> | undefined): (trade: Readonly<Trade>, key: string) => boolean {
    const maps = new Map<string, ReadonlySet<string>>();
    const mapsOf = (key: string): ReadonlySet<string> => {
        let found = maps.get(key);
        if (!found) {
            const picture = index ? buildGallery(index, [], lookup).find(each => each.hash === key) : undefined;
            found = new Set(picture ? photoMaps(picture) : [key]);
            maps.set(key, found);
        }
        return found;
    };
    return (trade, key) => {
        const wanted = mapsOf(key);
        return findMapArt(lookup, trade)?.pictures.some(hash => hash !== undefined && wanted.has(hash)) === true;
    };
}
