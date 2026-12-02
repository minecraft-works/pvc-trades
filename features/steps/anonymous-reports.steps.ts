/**
 * Step definitions for the anonymous reports (ADR-028)
 */
import { expect } from '@playwright/test';

import { failOnPage, leavePage, openReportingApp } from '../../tests/helpers/telemetry';
import { Given, Then, When } from './fixtures';

Given('the app is loaded with anonymous reports enabled', async ({ page }) => {
    await openReportingApp(page);
});

When('an error occurs on the page', async ({ page }) => {
    await failOnPage(page, 'Something broke');
});

When('I leave the page', async ({ page }) => {
    await leavePage(page);
});

Then('one anonymous report should be sent', async ({ page, telemetryBeacons }) => {
    await expect.poll(() => telemetryBeacons.length).toBe(1);
    await leavePage(page);
    expect(telemetryBeacons).toHaveLength(1);
});
