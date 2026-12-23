/**
 * Shop Tooltip - Proximity-based shop info display
 * 
 * Shows a shopping list tooltip when the player enters a shop area
 * during live navigation. Auto-hides after 4 seconds.
 * 
 * @module navigation/shop-tooltip
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { CartItem } from '../cart/cart-item.js';
import { icon } from '../rendering/icons.js';
import { replaceContent } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import { calculateRouteDistance } from '../routing/route-distance.js';
import type { RouteStop } from '../routing/route-stop.js';
import type { PlayerPosition } from '../stores/navigation-store.js';
import { describeTradeLine } from '../trade-line.js';
import { type NavSession, sessionPart, sessionTimeout } from './nav-session.js';

// ============================================================================
// Constants
// ============================================================================

/** Distance threshold to show shop tooltip (in blocks) */
const SHOP_NEARBY_THRESHOLD = 100;

/** Auto-hide delay for tooltip (in milliseconds) */
const AUTO_HIDE_DELAY_MS = 4000;

// ============================================================================
// Types
// ============================================================================

/**
 * Dependencies for the shop tooltip handler
 */
export interface ShopTooltipDependencies {
    /** Get the current navigation route */
    getRoute: () => RouteStop[];
    /** Get cart items at a specific location that aren't completed */
    getActiveCartItemsAtLocation: (x: number, z: number) => CartItem[];
    /** Get the tooltip DOM element */
    getTooltipElement: () => Element | null;
    /** Get the current player position (undefined if not tracking) */
    getPlayerPosition: () => PlayerPosition | undefined;
    /** The navigation running: the shop whose list showed is its own, and its list goes when it ends */
    getSession: () => NavSession;
}

/**
 * Result of finding the nearest shop
 */
interface NearestShopResult {
    shop: RouteStop;
    distance: number;
    shopKey: string;
}

// ============================================================================
// Helper Functions (module level for unicorn/consistent-function-scoping)
// ============================================================================

/**
 * Find the nearest shop within threshold distance
 * @param playerPosition - Current player position with x, z, and world
 * @param route - Array of route stops for the current navigation
 * @returns Nearest shop result with distance and key, or undefined if none within threshold
 */
export function findNearestShop(
    playerPosition: PlayerPosition,
    route: RouteStop[]
): NearestShopResult | undefined {
    let nearestShop: RouteStop | undefined;
    let nearestDistance = Infinity;

    for (const stop of route) {
        if (!stop.cartItem) { continue; }

        const distance = calculateRouteDistance(
            playerPosition.x, playerPosition.z, playerPosition.world,
            stop.x, stop.z, stop.world
        );

        if (distance < SHOP_NEARBY_THRESHOLD && distance < nearestDistance) {
            nearestDistance = distance;
            nearestShop = stop;
        }
    }

    if (!nearestShop) {
        return undefined;
    }

    return {
        shop: nearestShop,
        distance: nearestDistance,
        shopKey: `${nearestShop.x},${nearestShop.z}`
    };
}

/**
 * Render the shopping list tooltip content: per trade what to hand over and
 * what it gets in all, give → get
 * @param items - Shopping cart items to render in the tooltip
 * @returns Template for the tooltip content
 */
function renderTooltipContent(items: CartItem[]): TemplateResult {
    const itemRows = items.map(cartItem =>
        html`<li>${tradeLineTemplate(describeTradeLine(cartItem.trade, { times: cartItem.quantity }))}</li>`
    );
    // All items are at the same location, so they share the shop
    const shop = items[0]?.trade;
    const shopLabel = shop?.shopName ?? shop?.shopOwner;
    const shopLine = shopLabel ? html`<p class="tooltip-shop">${icon('store')}${shopLabel}</p>` : nothing;

    return html`
        <h4>${icon('cart')}Shopping List</h4>
        ${shopLine}
        <ul>${itemRows}</ul>
    `;
}

// ============================================================================
// Shop Tooltip Handler
// ============================================================================

/**
 * Create a shop tooltip handler with internal state.
 * 
 * The handler tracks which shop is currently shown to prevent
 * re-showing the tooltip when the player is still in the same area.
 * 
 * @param dependencies - Functions to access external state
 * @returns Function to update the tooltip based on player position
 * 
 * @example
 * ```typescript
 * const updateTooltip = createShopTooltipHandler({
 *     getRoute: () => currentRoute,
 *     getActiveCartItemsAtLocation: (x, z) => cartStore.items.filter(...),
 *     getTooltipElement: () => document.querySelector('#nav-shop-tooltip'),
 *     getPlayerPosition: () => navigationStore.playerPosition,
 *     getSession: () => navState.session
 * });
 * 
 * // Call on each player position update
 * updateTooltip();
 * ```
 */
export function createShopTooltipHandler(
    dependencies: ShopTooltipDependencies
): () => void {
    /** Each navigation's: the shop area the player is in, whose list showed, and the list's hiding */
    const shownOf = sessionPart((): { shopKey: string | undefined; cancelHide: (() => void) | undefined } => ({ shopKey: undefined, cancelHide: undefined }));

    function hideTooltip(): void {
        dependencies.getTooltipElement()?.classList.add('hidden');
    }

    /**
     * Show the tooltip, hidden again after a while or when the navigation ends
     * @param session - The navigation running
     * @param tooltip - The tooltip element to display
     * @param items - Cart items to render inside the tooltip
     */
    function showTooltip(session: NavSession, tooltip: Element, items: CartItem[]): void {
        replaceContent(tooltip, renderTooltipContent(items));
        tooltip.classList.remove('hidden');
        const shown = shownOf(session);
        shown.cancelHide?.();
        shown.cancelHide = sessionTimeout(session, hideTooltip, AUTO_HIDE_DELAY_MS);
        session.signal.addEventListener('abort', hideTooltip, { once: true });
    }

    /**
     * Update the shop tooltip based on current player position
     */
    return function updateNearbyShopTooltip(): void {
        const tooltip = dependencies.getTooltipElement();
        const playerPosition = dependencies.getPlayerPosition();

        if (!tooltip || !playerPosition) {
            return;
        }

        const session = dependencies.getSession();
        const shown = shownOf(session);
        const route = dependencies.getRoute();
        const nearestResult = findNearestShop(playerPosition, route);

        if (nearestResult?.shop.cartItem) {
            const { shop, shopKey } = nearestResult;

            // Only show tooltip when ENTERING a new shop area
            if (shown.shopKey !== shopKey) {
                shown.shopKey = shopKey;

                const itemsAtShop = dependencies.getActiveCartItemsAtLocation(shop.x, shop.z);
                showTooltip(session, tooltip, itemsAtShop);
            }
        } else {
            // Left all shop areas
            shown.shopKey = undefined;
        }
    };
}
