/**
 * Keyboard and touch helpers of the cart, route, watchlist and opportunity
 * scenarios (features/steps/dod-cart*.steps.ts)
 */
import { expect, type Locator, type Page } from '@playwright/test';

/** More presses than any dialog here has stops for the Tab key */
const MAX_TAB_PRESSES = 40;

/**
 * Press Tab until a control has the focus, as a keyboard user reaches it
 * @param page - Page
 * @param target - The control
 */
export async function tabTo(page: Page, target: Locator): Promise<void> {
    await expect(target).toBeVisible();
    for (let press = 0; press < MAX_TAB_PRESSES; press++) {
        if (await target.evaluate(element => element === document.activeElement)) { return; }
        await page.keyboard.press('Tab');
    }
    await expect(target, 'reached with the Tab key').toBeFocused();
}

/**
 * Check that controls are tall enough for a finger
 * @param controls - The controls, each visible
 * @param pixels - Their least height
 */
export async function expectAtLeastTall(controls: readonly Locator[], pixels: number): Promise<void> {
    for (const control of controls) {
        await expect(control).toBeVisible();
        const box = await control.boundingBox();
        expect(box?.height ?? 0, await control.evaluate(element => element.outerHTML.slice(0, 80))).toBeGreaterThanOrEqual(pixels);
    }
}

/**
 * Check that every visible control in a container is tall enough for a finger
 * @param container - Where the controls are
 * @param pixels - Their least height
 */
export async function expectButtonsAtLeastTall(container: Locator, pixels: number): Promise<void> {
    const buttons = container.getByRole('button');
    await expect(buttons.first()).toBeVisible();
    const visible: Locator[] = [];
    for (const button of await buttons.all()) {
        if (await button.isVisible()) { visible.push(button); }
    }
    await expectAtLeastTall(visible, pixels);
}
