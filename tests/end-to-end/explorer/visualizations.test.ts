import { expect, type Route } from '@playwright/test';
import { test, mockApiSuccess, mockApiConfig } from '../custom-context';
import {
  conceptsDetailPath,
  detailResponseCat,
  detailResponseCat2,
  facetResultPath,
  facetsResponse,
  searchResults as mockData,
  searchResultPath,
} from '../../support/mock-data';
import { getOption, userIsLoggedIn } from '../utils';

const countResultPath = '*/**/picsure/hpds/auth/query/sync';
const distributionsPath = '*/**/picsure/visualization/auth/distributions';

async function addFilterFromRow(page: import('@playwright/test').Page, rowIndex: number) {
  await page.locator(`#explorer-table-row-${rowIndex} button[title^=Filter]`).click();
  const firstItem = await getOption(page);
  await firstItem.click();
  await page.getByTestId('filter-add').click();
}

test.describe('Variable Distributions visualizations', () => {
  test.use({ storageState: 'tests/end-to-end/.auth/generalUser.json' });

  test.beforeEach(async ({ page }) => {
    await mockApiConfig(page, {
      features: [{ name: 'DIST_EXPLORER', value: 'true' }],
    });
    await mockApiSuccess(page, searchResultPath, mockData);
    await mockApiSuccess(page, facetResultPath, facetsResponse);
    await mockApiSuccess(page, countResultPath, '9999');
    await page.route(`${conceptsDetailPath}/${detailResponseCat.dataset}`, async (route: Route) => {
      const requestBody = route.request().postData() || '';
      if (requestBody.includes(detailResponseCat2.conceptPath)) {
        await route.fulfill({ json: detailResponseCat2 });
        return;
      }
      await route.fulfill({ json: detailResponseCat });
    });
  });

  test('shows an insufficient data warning for empty returned charts and graphs charts with data', async ({
    page,
  }) => {
    await mockApiSuccess(page, distributionsPath, {
      categoricalData: [
        {
          title: detailResponseCat.display,
          conceptPath: detailResponseCat.conceptPath,
          categoricalMap: {},
          obfuscated: false,
          xaxisName: detailResponseCat.display,
          yaxisName: 'Participants',
        },
        {
          title: detailResponseCat2.display,
          conceptPath: detailResponseCat2.conceptPath,
          categoricalMap: { Yes: 12, No: 4 },
          obfuscated: false,
          xaxisName: detailResponseCat2.display,
          yaxisName: 'Participants',
        },
      ],
      continuousData: [],
    });

    await page.goto('/explorer?search=somedata');
    await userIsLoggedIn(page);
    await addFilterFromRow(page, 0);
    await addFilterFromRow(page, 2);
    await page.getByTestId('results-distributions-open').click();

    const warning = page.getByTestId('explorer-visualizations-excluded-warning');
    await expect(warning).toBeVisible();
    await expect(warning).toContainText(
      'Some variables were excluded from visualization because there was insufficient participant data for the selected query.',
    );
    await expect(warning).toContainText(`TDS - ${detailResponseCat.display}`);
    await expect(
      page.locator('[aria-label="Column chart showing the visualization of Any tests today?"]'),
    ).toBeVisible();
    await expect(
      page.locator(
        '[aria-label="Column chart showing the visualization of Any family with heart attack?"]',
      ),
    ).not.toBeVisible();
  });

  test('does not show the insufficient data warning when all returned charts have data', async ({
    page,
  }) => {
    await mockApiSuccess(page, distributionsPath, {
      categoricalData: [
        {
          title: detailResponseCat.display,
          conceptPath: detailResponseCat.conceptPath,
          categoricalMap: { Yes: 1 },
          obfuscated: false,
          xaxisName: detailResponseCat.display,
          yaxisName: 'Participants',
        },
      ],
      continuousData: [],
    });

    await page.goto('/explorer?search=somedata');
    await userIsLoggedIn(page);
    await addFilterFromRow(page, 0);
    await page.getByTestId('results-distributions-open').click();

    await expect(page.getByTestId('explorer-visualizations-excluded-warning')).not.toBeVisible();
    await expect(
      page.locator(
        '[aria-label="Column chart showing the visualization of Any family with heart attack?"]',
      ),
    ).toBeVisible();
  });

  test('logs a plot image download', async ({ page }) => {
    await mockApiSuccess(page, distributionsPath, {
      categoricalData: [
        {
          title: detailResponseCat.display,
          conceptPath: detailResponseCat.conceptPath,
          categoricalMap: { Yes: 1 },
          obfuscated: false,
          xaxisName: detailResponseCat.display,
          yaxisName: 'Participants',
        },
      ],
      continuousData: [],
    });
    const downloads: { action?: string; metadata?: Record<string, unknown> }[] = [];
    await page.route('**/api/v1/log', (route) => {
      const { event_type, action, metadata } = route.request().postDataJSON() ?? {};
      if (event_type === 'DOWNLOAD') downloads.push({ action, metadata });
      // On to the fixture's handler, which checks the server would forward the event.
      return route.fallback();
    });

    await page.goto('/explorer?search=somedata');
    await userIsLoggedIn(page);
    await addFilterFromRow(page, 0);
    await page.getByTestId('results-distributions-open').click();
    const plot = page.locator(
      '[aria-label="Column chart showing the visualization of Any family with heart attack?"]',
    );
    await plot.hover();
    const download = page.waitForEvent('download');
    await plot.locator('[data-title="Download plot as a png"]').click();

    // Browsers replace the title's '?', so only its start and the extension are checked.
    expect((await download).suggestedFilename()).toMatch(/^Any family with heart attack.*\.png$/);
    // The log request is sent separately from the download, so it may land after it.
    await expect
      .poll(() => downloads)
      .toEqual([
        {
          action: 'visualization.image_download',
          metadata: {
            title: detailResponseCat.display,
            conceptPath: detailResponseCat.conceptPath,
            format: 'png',
          },
        },
      ]);
  });

  test('shows a loading message while the distributions are generated', async ({ page }) => {
    let releaseDistributions = () => {};
    const distributionsHeld = new Promise<void>((resolve) => (releaseDistributions = resolve));
    await page.route(distributionsPath, async (route: Route) => {
      await distributionsHeld;
      await route.fulfill({
        json: {
          categoricalData: [
            {
              title: detailResponseCat.display,
              conceptPath: detailResponseCat.conceptPath,
              categoricalMap: { Yes: 1 },
              obfuscated: false,
              xaxisName: detailResponseCat.display,
              yaxisName: 'Participants',
            },
          ],
          continuousData: [],
        },
      });
    });

    await page.goto('/explorer?search=somedata');
    await userIsLoggedIn(page);
    await addFilterFromRow(page, 0);
    await page.getByTestId('results-distributions-open').click();

    const status = page.locator('#explorer-visualizations').getByRole('status');
    await expect(status).toHaveText('Generating visualizations…');

    releaseDistributions();
    await expect(
      page.locator(
        '[aria-label="Column chart showing the visualization of Any family with heart attack?"]',
      ),
    ).toBeVisible();
    await expect(status).not.toBeAttached();
  });
});
