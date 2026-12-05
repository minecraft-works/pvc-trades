/**
 * The one lazy entry of sharing (ADR-031): opening a cart or watchlist link and
 * sharing the cart or the watchlist. A single chunk, so the app loads one file
 * (and keeps one preload entry in the initial bundle) for all. This is the one
 * place re-exports are used.
 *
 * @module app/share-lazy
 */

export { shareCart } from '../cart/cart-share.js';
export { openSharedLink } from './share-link.js';
export { openSharedWatchlist, shareWatchlist } from './share-watchlist.js';
