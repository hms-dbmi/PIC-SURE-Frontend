import { expect } from '@playwright/test';
import { test, mockApiSuccess, mockApiConfig } from '../../custom-context';
import {
  facetsResponse,
  openPlots,
  plots,
  searchResults as mockData,
} from '../../../support/data/explore';
import { facetResultPath, searchResultPath } from '../../../support/paths';

const distributionsPath = '*/**/picsure/visualization/open/distributions';
const openCountResultPath = '*/**/picsure/hpds/open/query/sync';

// Exact values carry a null variance, randomized ones the configured variance, and those below
// the threshold are sent as 0 with a variance of threshold - 1. Make sure there is one of each.
const [plot] = openPlots.categoricalData;
const [firstBar, secondBar] = Object.keys(plot.categoricalMap);
const distributionsResponse = {
  categoricalData: [
    {
      ...plot,
      categoricalMap: {
        ...plot.categoricalMap,
        [firstBar]: { count: 0, display: '< 10', variance: 9 },
        [secondBar]: { count: 12000, display: '12000', variance: null },
      },
    },
  ],
  continuousData: openPlots.continuousData,
};
const labels = [
  ...Object.values(distributionsResponse.categoricalData[0].categoricalMap),
  ...Object.values(openPlots.continuousData[0].continuousMap),
].map(({ display }) => display);

test.use({ storageState: 'tests/end-to-end/.auth/unauthenticated.json' });

test.describe('Discover distributions', () => {
  test('public access renders exact distributions without authentication', async ({ page }) => {
    await mockApiConfig(page, {
      features: [
        { name: 'OPEN', value: 'true' },
        { name: 'OPEN_EXPLORER', value: 'true' },
        { name: 'DISCOVER', value: 'true' },
      ],
    });
    await mockApiSuccess(page, searchResultPath, mockData);
    await mockApiSuccess(page, facetResultPath, facetsResponse);
    await mockApiSuccess(page, '*/**/picsure/hpds/auth/query/sync', '9999');
    await mockApiSuccess(page, distributionsPath, distributionsResponse);
    await mockApiSuccess(page, '*/**/picsure/visualization/auth/distributions', plots);
    const requestPromise = page.waitForRequest(
      (request) => request.url().includes('/visualization/') && request.method() === 'POST',
    );
    await page.goto('/discover/distributions');
    const request = await requestPromise;
    expect(request.url()).toContain('/visualization/auth/distributions');
    expect(request.headers()).not.toHaveProperty('authorization');
    await expect(page.locator('#explorer-plot-0')).toBeVisible();
    await expect(page.locator('#explorer-plot-1')).toBeVisible();
    await expect(page.locator('#explorer-plot-0')).toContainText(
      Object.values(plots.categoricalData[0].categoricalMap)[0].display,
    );
    await expect(page.locator('#explorer-plot-1')).toContainText(
      Object.values(plots.categoricalData[1].categoricalMap)[0].display,
    );
    await expect(page.locator('#explorer-visualizations')).not.toContainText('±');
    await expect(page.locator('#explorer-visualizations')).not.toContainText('< 10');
  });

  test('renders charts with backend-provided count, display, and variance', async ({ page }) => {
    // Given: the visualization endpoint returns the new wire shape
    // OPEN is required for unauthenticated access; DISCOVER keeps /discover/*
    // from being redirected to /explorer by the (public) layout guard.
    await mockApiConfig(page, {
      features: [
        { name: 'OPEN', value: 'true' },
        { name: 'DISCOVER', value: 'true' },
      ],
    });
    await mockApiSuccess(page, searchResultPath, mockData);
    await mockApiSuccess(page, facetResultPath, facetsResponse);
    await mockApiSuccess(page, openCountResultPath, '9999');
    await mockApiSuccess(page, distributionsPath, distributionsResponse);

    // When: opening the distributions page
    await page.goto('/discover/distributions');

    // Then: one categorical and one continuous plot render
    const visualizations = page.locator('#explorer-visualizations');
    await expect(page.locator('#explorer-plot-0')).toBeVisible();
    await expect(page.locator('#explorer-plot-1')).toBeVisible();

    // And the bar labels come straight from the backend display strings
    for (const label of labels) await expect(visualizations).toContainText(label);
  });

  test('DIST_EXPLORER_GRAPH_COLORS overrides the categorical chart bar colors', async ({
    page,
  }) => {
    // Given
    await mockApiConfig(page, {
      features: [
        { name: 'OPEN', value: 'true' },
        { name: 'DISCOVER', value: 'true' },
      ],
      settings: [
        {
          name: 'DIST_EXPLORER_GRAPH_COLORS',
          value: JSON.stringify(['#ff0000', '#00ff00', '#0000ff']),
        },
      ],
    });
    await mockApiSuccess(page, searchResultPath, mockData);
    await mockApiSuccess(page, facetResultPath, facetsResponse);
    await mockApiSuccess(page, openCountResultPath, '9999');
    await mockApiSuccess(page, distributionsPath, distributionsResponse);

    // When
    await page.goto('/discover/distributions');
    await expect(page.locator('#explorer-plot-0')).toBeVisible();

    // Then - the categorical plot's bars pick up the configured palette in order
    const bars = page.locator('#explorer-plot-0 .point path');
    await expect(bars.first()).toHaveAttribute('style', /fill:\s*rgb\(255,\s*0,\s*0\)/);
    await expect(bars.nth(1)).toHaveAttribute('style', /fill:\s*rgb\(0,\s*255,\s*0\)/);
  });
});
