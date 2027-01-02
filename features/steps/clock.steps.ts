/**
 * Time steps. Scenarios that depend on timers install Playwright's clock
 * before the page loads (page.clock.install()) and fast-forward it here,
 * instead of waiting in real time.
 */
import { When } from './fixtures';

When('{int} seconds pass', async ({ page }, seconds: number) => {
    await page.clock.runFor(seconds * 1000);
});

When('{int} minute(s) pass(es)', async ({ page }, minutes: number) => {
    await page.clock.runFor(minutes * 60_000);
});

When('{int} milliseconds pass', async ({ page }, milliseconds: number) => {
    await page.clock.runFor(milliseconds);
});

When('the clock is paused', async ({ page }) => {
    // From now on only runFor() moves the page's time on. The target must still
    // be ahead of the page time when the call arrives, hence the margin.
    await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 500);
});
