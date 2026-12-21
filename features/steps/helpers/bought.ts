/**
 * The cart as the page keeps it, for the scenarios of stops being bought: a
 * stop ticked off (arriving at it, its dot or marker, the game mod) is bought
 * and leaves the cart on every device (docs/sync-protocol.md, ADR-050)
 */
import { expect, type Page } from '@playwright/test';

/** A cart line as localStorage keeps it */
interface StoredLine {
    readonly quantity: number;
    readonly trade: { readonly x: number; readonly z: number };
}

/**
 * The cart's lines with a quantity
 * @param page - Page
 * @returns The lines, as stored
 */
async function storedLines(page: Page): Promise<readonly StoredLine[]> {
    return page.evaluate(() => (JSON.parse(localStorage.getItem('shop-trades-cart') ?? '[]') as StoredLine[]).filter(line => line.quantity > 0));
}

/**
 * How many lines the cart has
 * @param page - Page
 * @returns The count
 */
export async function cartLineCount(page: Page): Promise<number> {
    const lines = await storedLines(page);
    return lines.length;
}

/**
 * How many of the cart's lines are trades of the shop at a place
 * @param page - Page
 * @param x - The shop's x
 * @param z - The shop's z
 * @returns The count
 */
export async function linesAt(page: Page, x: number, z: number): Promise<number> {
    const lines = await storedLines(page);
    return lines.filter(line => line.trade.x === x && line.trade.z === z).length;
}

/**
 * Wait until the shop at a place is bought: its lines left the cart
 * @param page - Page
 * @param x - The shop's x
 * @param z - The shop's z
 */
export async function expectBoughtAt(page: Page, x: number, z: number): Promise<void> {
    await expect.poll(() => linesAt(page, x, z), { message: `the cart's lines of the shop at (${String(x)}, ${String(z)})` }).toBe(0);
}

/**
 * Undo the last purchase that left the cart, from its toast
 * @param page - Page
 */
export async function undoBought(page: Page): Promise<void> {
    await page.locator('.toast', { hasText: /Bought \d/ }).last().getByRole('button', { name: 'Undo' }).click();
}
