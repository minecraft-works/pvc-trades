/**
 * Step definitions for the privacy dialog and the anonymous reports (ADR-028)
 */
import { expect } from '@playwright/test';

import { waitForTrades } from '../../tests/helpers/app';
import { failOnPage, leavePage, openReportingApp } from '../../tests/helpers/telemetry';
import { Given, Then, When } from './fixtures';

const SELECTOR_PRIVACY_DIALOG = '#privacy-dialog';
const SELECTOR_REPORTS_OPTION = '#privacy-reports';

Given('the app is loaded with anonymous reports enabled', async ({ page }) => {
    await openReportingApp(page);
});

When('I open the privacy dialog', async ({ page }) => {
    await page.locator('#open-privacy').click();
    await expect(page.locator(SELECTOR_PRIVACY_DIALOG)).toBeVisible();
});

When('I turn off anonymous reports', async ({ page }) => {
    await page.locator(SELECTOR_REPORTS_OPTION).uncheck();
    await page.locator('#close-privacy').click();
    await expect(page.locator(SELECTOR_PRIVACY_DIALOG)).toBeHidden();
});

When('an error occurs on the page', async ({ page }) => {
    await failOnPage(page, 'Something broke');
});

When('I leave the page', async ({ page }) => {
    await leavePage(page);
});

When('I reload the page and wait for the trades', async ({ page }) => {
    await page.reload();
    await waitForTrades(page);
});

Then('one anonymous report should be sent', async ({ page, telemetryBeacons }) => {
    await expect.poll(() => telemetryBeacons.length).toBe(1);
    await leavePage(page);
    expect(telemetryBeacons).toHaveLength(1);
});

Then('no anonymous report should be sent', ({ telemetryBeacons }) => {
    expect(telemetryBeacons).toEqual([]);
});

Then('anonymous reports should be turned off in the dialog', async ({ page }) => {
    await expect(page.locator(SELECTOR_REPORTS_OPTION)).not.toBeChecked();
});
