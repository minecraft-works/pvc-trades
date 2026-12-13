/**
 * A cart line: a trade and how many times to make it.
 *
 * @module cart/cart-item
 */

import type { Trade } from '../types.js';

export interface CartItem {
    trade: Trade;
    quantity: number;
    /** Place in the route's set order (a flip or trade chain, ADR-047); items without one are sorted by distance */
    step?: number;
}
