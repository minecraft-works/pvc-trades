/**
 * Time steps. Scenarios that depend on timers install Playwright's clock
 * before the page loads (page.clock.install()) and fast-forward it here,
 * instead of waiting in real time.
 */
import { When } from './fixtures';

When('{int} seconds pass', async ({ page }, seconds: number) => {
    await page.clock.runFor(seconds * 1000);
});
