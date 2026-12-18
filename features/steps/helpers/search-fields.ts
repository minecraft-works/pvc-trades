/**
 * Leaving the search fields before clicking elsewhere: a field's list covers
 * the rows and tabs while it is open, and while typing it opens only once the
 * keys rest (QUICK_SEARCH.MENU_REST_MS), so a check for it right after typing
 * can miss it
 */
import type { Page } from '@playwright/test';

/**
 * Move the focus off a search field: its list closes, and one still waiting
 * for the typing to rest stays closed
 * @param page - Page
 */
export async function leaveSearchFields(page: Page): Promise<void> {
    await page.evaluate(() => {
        const field = document.activeElement;
        if (field instanceof HTMLInputElement && field.closest('.search-box')) { field.blur(); }
    });
}
