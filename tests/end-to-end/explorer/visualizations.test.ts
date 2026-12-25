import { expect, type Page, type Route } from '@playwright/test';
import { test, mockApiSuccess, mockApiConfig, mockConceptLookups } from '../custom-context';
import {
  details,
  facetsResponse,
  plots,
  searchResults as mockData,
} from '../../support/data/explore';
import { facetResultPath, searchResultPath } from '../../support/paths';
import { getOption, userIsLoggedIn } from '../utils';

const countResultPath = '*/**/picsure/hpds/auth/query/sync';
const distributionsPath = '*/**/picsure/visualization/auth/distributions';

async function addFilterFromRow(page: Page, rowIndex: number) {
  await page.locator(`#explorer-table-row-${rowIndex} button[title^=Filter]`).click();
  const firstItem = await getOption(page);
  await firstItem.click();
  await page.getByTestId('filter-add').click();
}

test.describe('Variable Distributions visualizations', () => {
  const [heartPlot, educationPlot] = plots.categoricalData;
  const plotOf = (page: Page, { title }: { title: string }) =>
    page.locator(`[aria-label="Column chart showing the visualization of ${title}"]`);

  test.use({ storageState: 'tests/end-to-end/.auth/generalUser.json' });

  test.beforeEach(async ({ page }) => {
    await mockApiConfig(page, {
      features: [{ name: 'DIST_EXPLORER', value: 'true' }],
    });
    await mockApiSuccess(page, searchResultPath, mockData);
    await mockApiSuccess(page, facetResultPath, facetsResponse);
    await mockApiSuccess(page, countResultPath, '9999');
    await mockConceptLookups(page);
  });

  test('shows an insufficient data warning for empty returned charts and graphs charts with data', async ({
    page,
  }) => {
    await mockApiSuccess(page, distributionsPath, {
      categoricalData: [{ ...heartPlot, categoricalMap: {} }, educationPlot],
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
    await expect(warning).toContainText(`${details[0].studyAcronym} - ${details[0].display}`);
    await expect(plotOf(page, educationPlot)).toBeVisible();
    await expect(plotOf(page, heartPlot)).not.toBeVisible();
  });

  test('does not show the insufficient data warning when all returned charts have data', async ({
    page,
  }) => {
    await mockApiSuccess(page, distributionsPath, {
      categoricalData: [heartPlot],
      continuousData: [],
    });

    await page.goto('/explorer?search=somedata');
    await userIsLoggedIn(page);
    await addFilterFromRow(page, 0);
    await page.getByTestId('results-distributions-open').click();

    await expect(page.getByTestId('explorer-visualizations-excluded-warning')).not.toBeVisible();
    await expect(plotOf(page, heartPlot)).toBeVisible();
  });

  test('logs a plot image download', async ({ page }) => {
    await mockApiSuccess(page, distributionsPath, {
      categoricalData: [heartPlot],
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
    const plot = plotOf(page, heartPlot);
    await plot.hover();
    const download = page.waitForEvent('download');
    await plot.locator('[data-title="Download plot as a png"]').click();

    const filename = (await download).suggestedFilename();
    // Browsers replace the title's ':', so only the rest of it is checked.
    expect(filename).toContain(details[0].display);
    expect(filename).toMatch(/\.png$/);
    // The log request is sent separately from the download, so it may land after it.
    await expect
      .poll(() => downloads)
      .toEqual([
        {
          action: 'visualization.image_download',
          metadata: {
            title: heartPlot.title,
            conceptPath: details[0].conceptPath,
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
          categoricalData: [heartPlot],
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
    await expect(plotOf(page, heartPlot)).toBeVisible();
    await expect(status).not.toBeAttached();
  });
});
