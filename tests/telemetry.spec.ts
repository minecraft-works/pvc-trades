/**
 * Real-user monitoring (src/telemetry, ADR-028): one anonymous report per
 * page view when the visitor leaves, nothing without consent or without a
 * configured Worker. The Worker is mocked; beacons are collected by the
 * `telemetryBeacons` fixture.
 */

import { openApp } from './helpers/app';
import { expect, test } from './helpers/global-setup';
import { setupMockRoutes } from './helpers/layout-fixtures';
import { failOnPage, leavePage, openReportingApp } from './helpers/telemetry';

interface Report {
    v: number;
    b: string;
    d: string;
    c?: string;
    nav?: string;
    e: Record<string, unknown>[];
}

function parseReport(body: string | undefined): Report {
    expect(body).toBeDefined();
    return JSON.parse(body ?? '{}') as Report;
}

test.describe('Anonymous reports', () => {
    test('sends one scrubbed error report when the page is hidden', async ({ page, telemetryBeacons }) => {
        await openReportingApp(page, { query: '?buy=iron#cart=secrethash' });

        await failOnPage(page, "Cannot find 'iron' at https://example.test/pvc-trades/?buy=iron");
        await leavePage(page);

        await expect.poll(() => telemetryBeacons.length).toBe(1);
        const report = parseReport(telemetryBeacons[0]);
        expect(report).toMatchObject({ v: 1, b: expect.stringMatching(/^(?:dev|[\w-]{8})$/), d: 'd' });
        expect(report.e).toEqual([{ t: 'err', k: 'rejection', m: expect.stringMatching(/^Cannot find … at \S*…$/), src: expect.stringMatching(/^boom\.js:\d+:\d+$/) }]);
        expect(telemetryBeacons[0]).not.toMatch(/secret|iron|localhost|example\.test|pvc-trades\/|\?|#/);

        // A second leave (visibilitychange and pagehide both fire) has nothing new to report
        await leavePage(page);
        await expect(page.locator('#privacy-footer')).toBeVisible();
        expect(telemetryBeacons).toHaveLength(1);
    });

    test('measures Core Web Vitals on a sampled view and sends them when the page is hidden', async ({ page, telemetryBeacons }) => {
        await openReportingApp(page, { sampled: true });

        await expect.poll(async () => {
            await leavePage(page);
            return telemetryBeacons.length;
        }, { timeout: 15_000 }).toBeGreaterThan(0);

        const events = telemetryBeacons.flatMap(body => parseReport(body).e);
        expect(events.length).toBeGreaterThan(0);
        for (const event of events) {
            expect(event).toMatchObject({ t: 'vital', n: expect.stringMatching(/^(?:LCP|INP|CLS|FCP|TTFB)$/), v: expect.any(Number), r: expect.stringMatching(/^(?:g|ni|p)$/) });
            expect(Object.keys(event).toSorted((a, b) => a.localeCompare(b))).toEqual(['n', 'r', 't', 'v']);
        }
        expect(telemetryBeacons.join('')).not.toMatch(/localhost|http/);

        // web-vitals reports CLS and INP again when the page is hidden again: each is sent once
        await leavePage(page);
        await leavePage(page);
        const names = telemetryBeacons.flatMap(body => parseReport(body).e.map(event => event['n']));
        expect(new Set(names).size).toBe(names.length);
    });

    test('sends nothing when the visitor opted out', async ({ page, telemetryBeacons }) => {
        await openReportingApp(page, {
            sampled: true,
            beforeLoad: () => { localStorage.setItem('shop-trades-telemetry', 'off'); },
        });

        await failOnPage(page, 'Opted out', false);
        await leavePage(page);

        expect(telemetryBeacons).toEqual([]);
    });

    test('sends nothing with Global Privacy Control', async ({ page, telemetryBeacons }) => {
        await openReportingApp(page, {
            sampled: true,
            beforeLoad: () => { Object.defineProperty(navigator, 'globalPrivacyControl', { value: true }); },
        });

        await failOnPage(page, 'GPC', false);
        await leavePage(page);

        expect(telemetryBeacons).toEqual([]);
    });

    test('sends nothing with Do Not Track', async ({ page, telemetryBeacons }) => {
        await openReportingApp(page, {
            sampled: true,
            beforeLoad: () => { Object.defineProperty(navigator, 'doNotTrack', { value: '1' }); },
        });

        await failOnPage(page, 'DNT', false);
        await leavePage(page);

        expect(telemetryBeacons).toEqual([]);
    });

    test('loads nothing and shows no privacy link without a telemetryUrl', async ({ page, telemetryBeacons }) => {
        const requested: string[] = [];
        page.on('request', request => { requested.push(new URL(request.url()).pathname); });
        await page.addInitScript(() => { Math.random = () => 0; });
        await setupMockRoutes(page);
        await openApp(page);

        await failOnPage(page, 'No Worker', false);
        await leavePage(page);

        expect(telemetryBeacons).toEqual([]);
        expect(requested.filter(path => /\/(?:session|rum|web-vitals|privacy-dialog)[.-]/.test(path))).toEqual([]);
        await expect(page.locator('#privacy-footer')).toBeHidden();
    });
});
