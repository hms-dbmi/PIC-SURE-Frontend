import { expect, type Route, type Page } from '@playwright/test';
import {
  test,
  mockApiSuccess,
  mockApiSuccessByMethod,
  mockApiConfig,
  mockApiFail,
  mockQuerySync,
} from '../custom-context';
import {
  conceptTreePath,
  conceptsDetailPath,
  detailResponseCat,
  detailResponseCatSameDataset,
  searchResults as mockData,
  searchResultPath,
  searchResultPathForSampleIds,
  facetResultPath,
  facetsResponse,
  geneValues,
  newDatasetResponse,
  availableDatasetResponse,
  picsureUser,
  mockDataWithChildren,
  datasets,
} from '../../support/mock-data';
import {
  getOption,
  userIsLoggedIn,
  chooseGenomicFilterType,
  expectAnimationsFinished,
} from '../utils';
import { tones } from '#lib/ui/surface.ts';
import configJson from '../../../src/lib/assets/configuration.json' with { type: 'json' };

const { codeBlocks } = configJson.explorePage;

const queryPath = '*/**/picsure/hpds/auth/query';
const countResultPath = `${queryPath}/sync`;
const openCountResultPath = '*/**/picsure/hpds/open/query/sync';

// Standard identifiers that should be present
const standardIdentifiers = [
  {
    name: 'Patient ID',
    description: 'Patient identifier.',
    type: 'Categorical',
  },
];

test.use({ storageState: 'tests/end-to-end/.auth/generalUser.json' });

const baseExportFeatures = [
  { name: 'ALLOW_DOWNLOAD', value: 'true' },
  { name: 'ALLOW_EXPORT_ENABLED', value: 'true' },
  { name: 'ALLOW_EXPORT', value: 'true' },
  { name: 'ANALYZE_API', value: 'true' },
  { name: 'DOWNLOAD_AS_PFB', value: 'true' },
  { name: 'ENABLE_SAMPLE_ID_CHECKBOX', value: 'true' },
  { name: 'SHOW_TREE_STEP', value: 'true' },
  { name: 'EXPORT_TIMESERIES', value: 'false' },
];
const baseExportSettings = [{ name: 'EXPORT_SYSTEM_FIELDS', value: '_consents' }];

async function setupExportPageAndAddFilterAndExport(
  page: Page,
  includeGenomicFilter: boolean = false,
  count: number = 9999,
) {
  await mockApiSuccess(page, `${conceptTreePath}?depth=4`, [mockDataWithChildren]);
  await mockApiSuccess(
    page,
    `${conceptsDetailPath}/${detailResponseCat.dataset}`,
    detailResponseCat,
  );
  await mockApiSuccess(page, facetResultPath, facetsResponse);
  await mockApiSuccess(page, searchResultPath, mockData);
  await mockApiSuccess(page, countResultPath, count);
  await mockApiSuccess(page, `*/**/picsure/hpds/auth/search/values*`, geneValues);
  await page.goto('/explorer?search=age');
  await userIsLoggedIn(page);

  const expectedRowIds = mockData.content.map((row) => row.conceptPath);
  const tableBody = page.locator('tbody');
  await expect(tableBody).toBeVisible();

  const firstRow = tableBody.locator('tr').nth(0);
  const filterIcon = firstRow.locator('td').last().locator('button').nth(1);
  await filterIcon.click();
  const firstFilter = await getOption(page);
  await firstFilter.click();
  const addFilterButton = page.getByTestId('filter-add');
  await addFilterButton.click();
  await expect(page.getByTestId(`results-filter-item-${expectedRowIds[0]}`)).toBeVisible();

  const secondRow = tableBody.locator('tr').nth(1);
  const exportButton = secondRow.locator('td').last().locator('button').last();
  await exportButton.click();
  await expect(page.getByTestId(`results-export-item-${expectedRowIds[1]}`)).toBeVisible();

  if (includeGenomicFilter) {
    await page.getByTestId('explorer-genomic-filter-open').click();
    await chooseGenomicFilterType(page, 'gene');
    await expect(page.getByTestId('genomic-filter-add')).not.toBeEnabled();
    const optionsContainer = page.getByTestId('ui-options-selection-list-available');
    await optionsContainer.getByLabel(geneValues.results[0]).click();
    await mockApiSuccess(page, countResultPath, 200);
    await page.getByTestId('genomic-filter-add').click();
  }

  const exportForAnalysisButton = page.locator('button#results-export-open');
  await expect(exportForAnalysisButton).toBeVisible();
  await exportForAnalysisButton.click();
}

/** Mocks what Next on Data Format and the Start Analysis step call after the query is submitted. */
async function mockDatasetSave(page: Page) {
  await mockApiSuccess(page, `*/**/picsure/operations/dataset/named`, newDatasetResponse);
  await mockApiSuccessByMethod(
    page,
    `${queryPath}/${newDatasetResponse.picsureResultId}/status`,
    'GET',
    availableDatasetResponse,
  );
  await mockApiSuccess(page, '*/**/psama/user/me?hasToken', picsureUser);
}

async function checkStepRenderedCorrectly(
  page: Page,
  stepNumber: number,
  headerText: string,
  nextStepDisabled: boolean = false,
  nextStepButtonText: string = 'Next',
  showSummary: boolean = true,
) {
  const stepHeader = page.locator('li.stepper-header-step').nth(stepNumber - 1);
  const step = stepHeader.locator('span');
  await expect(step).toContainClass(tones['filled-primary']);
  await expect(page.locator('header.step-header')).toHaveText(headerText);

  // Check that the summary section is rendered if expected
  if (showSummary) {
    await expect(page.locator('div#export-summary-stats')).toBeVisible();
  } else {
    await expect(page.locator('div#export-summary-stats')).not.toBeVisible();
  }

  // Check that the next button is rendered with correct text and disabled state
  const nextButton = page.getByTestId(
    nextStepButtonText === 'Next' ? 'ui-stepper-next' : 'ui-stepper-complete',
  );
  await expect(nextButton).toBeVisible();
  await expect(nextButton).toContainText(nextStepButtonText);
  if (nextStepDisabled) {
    await expect(nextButton).toBeDisabled();
  } else {
    await expect(nextButton).toBeEnabled();
  }
}

const exportFeatures = [
  { name: 'ALLOW_DOWNLOAD', value: 'true' },
  { name: 'ALLOW_EXPORT_ENABLED', value: 'true' },
  { name: 'ALLOW_EXPORT', value: 'true' },
  { name: 'ANALYZE_API', value: 'true' },
  { name: 'DOWNLOAD_AS_PFB', value: 'true' },
  { name: 'ENABLE_REDCAP_EXPORT', value: 'false' },
  { name: 'ENABLE_SAMPLE_ID_CHECKBOX', value: 'true' },
  { name: 'SHOW_TREE_STEP', value: 'true' },
  { name: 'EXPORT_TIMESERIES', value: 'false' },
];
const exportSettings = [{ name: 'EXPORT_SYSTEM_FIELDS', value: '_consents' }];

test.describe('Export Page', () => {
  test.beforeEach(async ({ page }) => {
    await mockApiConfig(page, {
      features: baseExportFeatures,
      settings: baseExportSettings,
    });
  });

  test('named step badges fit a 400px viewport', async ({ page }) => {
    await setupExportPageAndAddFilterAndExport(page);
    await page.setViewportSize({ width: 400, height: 900 });
    const rail = page.getByRole('list', { name: 'Steps' });
    await expect(rail.getByRole('listitem')).toHaveText([
      'Cohort Details',
      'Select Variables',
      'Data Format',
      'Start Analysis',
    ]);
    await expect(rail.locator('[aria-current="step"]')).toHaveText('Cohort Details');
    await expect(page.locator('#export-summary-stats')).toBeVisible();
    await expectAnimationsFinished(page.locator('.main-content'));
    await expect
      .poll(() =>
        rail.evaluate((element) => {
          const railBounds = element.getBoundingClientRect();
          return [...element.querySelectorAll('span')].every((badge) => {
            const bounds = badge.getBoundingClientRect();
            return (
              bounds.left >= Math.max(0, railBounds.left) &&
              bounds.right <= Math.min(window.innerWidth, railBounds.right)
            );
          });
        }),
      )
      .toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      400,
    );
  });

  test('the review table scrolls inside its own box at 400px', async ({ page }) => {
    await setupExportPageAndAddFilterAndExport(page);
    await page.setViewportSize({ width: 400, height: 900 });
    const tableWrap = page
      .getByRole('table', { name: 'Export summary' })
      .locator('xpath=ancestor::div[contains(@class, "table-wrap")][1]');
    await expectAnimationsFinished(page.locator('.main-content'));
    await expect
      .poll(() =>
        tableWrap.evaluate((wrap) => {
          const appPage = document.getElementById('app-page')!;
          return {
            wrapScrolls: wrap.scrollWidth > wrap.clientWidth,
            wrapInViewport: wrap.getBoundingClientRect().right <= window.innerWidth,
            pageOverflows: appPage.scrollWidth > appPage.clientWidth,
          };
        }),
      )
      .toEqual({ wrapScrolls: true, wrapInViewport: true, pageOverflows: false });
  });

  test('Empty Export page renders', async ({ page }) => {
    await page.goto('/explorer/export');
    await userIsLoggedIn(page);
    await expect(page).toHaveURL('/explorer/export');
    await expect(page.locator('h1')).toHaveText('Export Data for Research Analysis');
    await expect(page.getByRole('button', { name: 'Learn How' })).toBeVisible();
    await expect(page.getByTestId('ui-page-back')).toBeVisible();
  });

  test('Export page renders', async ({ page }) => {
    await setupExportPageAndAddFilterAndExport(page);
    await expect(page).toHaveURL('/explorer/export');
  });

  test('MAX_DATA_POINTS_FOR_EXPORT below the participant count locks the review step with a warning', async ({
    page,
  }) => {
    // Given - the mocked participant count (9999) exceeds this max of 10
    await mockApiConfig(page, {
      features: baseExportFeatures,
      settings: [...baseExportSettings, { name: 'MAX_DATA_POINTS_FOR_EXPORT', value: '10' }],
    });

    // When
    await setupExportPageAndAddFilterAndExport(page);

    // Then
    await expect(page).toHaveURL('/explorer/export');
    await expect(page.getByTestId('export-review-error')).toBeVisible();
    await expect(page.getByTestId('export-review-error')).toContainText(
      'exceeds 10 estimated data points',
    );
    await expect(page.getByTestId('ui-stepper-next')).toBeDisabled();
  });

  test('a variable selected in the tree that takes the export over the limit locks the tree step', async ({
    page,
  }) => {
    // Given - 9999 participants: the filter and the added variable fit under 25,000, a third doesn't
    await mockApiConfig(page, {
      features: baseExportFeatures,
      settings: [...baseExportSettings, { name: 'MAX_DATA_POINTS_FOR_EXPORT', value: '25000' }],
    });
    await setupExportPageAndAddFilterAndExport(page);
    const other = { ...mockDataWithChildren, conceptPath: '\\OTHER\\', name: 'other' };
    await mockApiSuccess(page, `${conceptTreePath}?depth=4`, [
      mockDataWithChildren,
      { ...other, children: undefined },
    ]);
    await page.getByTestId('ui-stepper-next').click();
    await expect(page.getByTestId('ui-tree-checkbox-other-other')).toBeVisible();
    await expect(page.getByTestId('export-tree-error')).toBeHidden();

    // When
    await page.getByTestId('ui-tree-checkbox-other-other').click();

    // Then
    await expect(page.getByTestId('export-tree-error')).toContainText(
      'exceeds 25,000 estimated data points',
    );
    await expect(page.getByTestId('ui-stepper-next')).toBeDisabled();
  });

  test('Export page renders expected data', async ({ page }) => {
    await setupExportPageAndAddFilterAndExport(page);
    await expect(page).toHaveURL('/explorer/export');
    await expect(page.locator('header.step-header')).toHaveText('Review Cohort Details:');

    // Verify the table body is visible
    const tableBody = page.locator('tbody');
    await expect(tableBody).toBeVisible();

    // Verify standard identifiers come first (Patient ID hardcoded, then system fields from env)
    for (let i = 0; i < standardIdentifiers.length; i++) {
      await expect(page.locator(`#export-summary-table-row-${i}-col-0`)).toHaveText(
        standardIdentifiers[i].name,
      );
      await expect(page.locator(`#export-summary-table-row-${i}-col-1`)).toHaveText(
        standardIdentifiers[i].description,
      );
      await expect(page.locator(`#export-summary-table-row-${i}-col-2`)).toHaveText(
        standardIdentifiers[i].type,
      );
    }

    // System field from VITE_EXPORT_SYSTEM_FIELDS (_consents)
    const systemFieldOffset = standardIdentifiers.length;
    await expect(page.locator(`#export-summary-table-row-${systemFieldOffset}-col-0`)).toHaveText(
      '_consents',
    );

    // Filter row
    const filterRowIndex = systemFieldOffset + 1;
    await expect(page.locator(`#export-summary-table-row-${filterRowIndex}-col-0`)).toHaveText(
      detailResponseCat.display,
    );
    await expect(page.locator(`#export-summary-table-row-${filterRowIndex}-col-1`)).toHaveText(
      detailResponseCat.description,
    );
    await expect(page.locator(`#export-summary-table-row-${filterRowIndex}-col-2`)).toHaveText(
      detailResponseCat.type,
    );

    // Export row
    const exportRowIndex = filterRowIndex + 1;
    await expect(page.locator(`#export-summary-table-row-${exportRowIndex}-col-0`)).toHaveText(
      detailResponseCatSameDataset.display,
    );
    await expect(page.locator(`#export-summary-table-row-${exportRowIndex}-col-1`)).toHaveText(
      detailResponseCatSameDataset.description,
    );
    await expect(page.locator(`#export-summary-table-row-${exportRowIndex}-col-2`)).toHaveText(
      detailResponseCatSameDataset.type,
    );
  });

  test('never queries the open endpoint, even with DISCOVER enabled', async ({ page }) => {
    await mockApiConfig(page, {
      features: [
        ...exportFeatures,
        { name: 'DISCOVER', value: 'true' },
        // Required for the Genomic Filtering entry point to render at all.
        { name: 'ENABLE_GENE_QUERY', value: 'true' },
        { name: 'ENABLE_SNP_QUERY', value: 'true' },
      ],
      settings: exportSettings,
    });

    const openQueryUrls: string[] = [];
    await page.route(openCountResultPath, async (route: Route) => {
      openQueryUrls.push(route.request().url());
      await route.fulfill({ json: { '\\_studies_consents\\': 9999 } });
    });

    await setupExportPageAndAddFilterAndExport(page, true);
    await expect(page).toHaveURL('/explorer/export');

    const nextButton = page.getByTestId('ui-stepper-next');
    await checkStepRenderedCorrectly(page, 1, 'Review Cohort Details:', false, 'Next', true);
    await nextButton.click();
    await checkStepRenderedCorrectly(page, 2, 'Finalize Data:', false, 'Next', true);
    await nextButton.click();
    await checkStepRenderedCorrectly(page, 3, 'Choose a Data Format:', true, 'Next', true);

    expect(openQueryUrls).toEqual([]);
  });

  test('logs each stepper move with the step it lands on', async ({ page }) => {
    // Given
    const logs: { action?: string; metadata?: Record<string, unknown> }[] = [];
    await page.route('**/api/v1/log', (route) => {
      const { action, metadata } = route.request().postDataJSON() ?? {};
      if (action?.startsWith('export.stepper')) logs.push({ action, metadata });
      return route.fulfill({ status: 202, json: { result: 'accepted' } });
    });
    await setupExportPageAndAddFilterAndExport(page);
    const nextButton = page.getByTestId('ui-stepper-next');

    // When
    await nextButton.click();
    await expect(page.locator('header.step-header')).toHaveText('Finalize Data:');
    await page.getByTestId('ui-stepper-back').click();
    await expect(page.locator('header.step-header')).toHaveText('Review Cohort Details:');

    // Then
    await expect
      .poll(() => logs)
      .toEqual([
        { action: 'export.stepper_next', metadata: { step: 1, stepName: 'select-variables' } },
        { action: 'export.stepper_back', metadata: { step: 0, stepName: 'review' } },
      ]);
  });

  test('All steps render as expected', async ({ page }) => {
    await setupExportPageAndAddFilterAndExport(page);
    await expect(page).toHaveURL('/explorer/export');
    const nextButton = page.getByTestId('ui-stepper-next');

    // Review Cohort Details
    await checkStepRenderedCorrectly(page, 1, 'Review Cohort Details:', false, 'Next', true);
    await nextButton.click();

    // Tree Step
    await checkStepRenderedCorrectly(page, 2, 'Finalize Data:', false, 'Next', true);
    await nextButton.click();

    // Data Format
    await checkStepRenderedCorrectly(page, 3, 'Choose a Data Format:', true, 'Next', true);
    const csvExportOption = page.getByTestId('export-type-csv');
    const pfbExportOption = page.getByTestId('export-type-pfb');
    await expect(csvExportOption).toBeChecked();
    await expect(pfbExportOption).not.toBeChecked();
    await expect(page.getByTestId('export-type-timeseries')).toHaveCount(0);
    await pfbExportOption.check();
    await expect(csvExportOption).not.toBeChecked();
    await expect(page.getByTestId('format-preview')).toContainText('Data dictionary');
    await csvExportOption.check();
    await expect(pfbExportOption).not.toBeChecked();
    await expect(page.getByRole('radio', { name: 'Sample Dataset' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Manage Datasets page' })).toHaveAttribute(
      'href',
      '/dataset',
    );
    await page.getByLabel('Name your dataset').fill('test-dataset');
    await expect(nextButton).toBeEnabled();
    await mockApiSuccess(page, queryPath, newDatasetResponse);
    await mockDatasetSave(page);
    await nextButton.click();

    // Start Analysis
    await checkStepRenderedCorrectly(
      page,
      4,
      'Start Analysis: Follow these three steps to start your analysis.',
      false,
      'Done',
      true,
    );
    await expect(page.getByTestId('export-dataset-name')).toHaveText('test-dataset');
    await expect(page.getByTestId('export-dataset-id')).toContainText(
      newDatasetResponse.picsureResultId,
    );
    await expect(page.getByTestId('export-dataset-data')).toContainText(
      'Data Frame or CSV · Full Dataset',
    );
    const steps = page.getByTestId('analysis-step');
    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0)).toContainText('STEP 1:');
    await expect(steps.nth(1)).toContainText(
      'STEP 2: Copy and paste either Python or R code in an analysis workspace.',
    );
    await expect(steps.nth(2)).toContainText('STEP 3: Copy your personal access token');
    const tabGroup = steps.nth(1).getByTestId('ui-tabs-list');
    await expect(tabGroup.getByTestId('ui-tabs-control')).toHaveText(['Python', 'R']);
    const codeBlock = page.getByTestId('ui-tabs-panel').locator('.code-block').first();
    await expect(codeBlock).toBeVisible();
    await expect(codeBlock).toContainText('python');
    await expect(codeBlock).toContainText('%pip install picsure');
    await expect(codeBlock).toContainText(`session.runQueryByID(queryID)`);
    await expect(codeBlock).toContainText(`queryID = "${newDatasetResponse.picsureResultId}"`);
    await expect(codeBlock).not.toContainText('github.com');
    const origin = new URL(page.url()).origin;
    await expect(codeBlock).toContainText(`platform="${origin}"`);
    const rTab = tabGroup.getByTestId('ui-tabs-control').nth(1);
    await rTab.click();
    const rCodeBlock = page
      .getByTestId('ui-tabs-panel')
      .locator('.code-block')
      .filter({ visible: true });
    await expect(rCodeBlock).toContainText(
      codeBlocks.RExport.replace('{{PICSURE_ORIGIN}}', origin).replace(
        '{{queryId}}',
        newDatasetResponse.picsureResultId,
      ),
    );
    await expect(rCodeBlock).toContainText(`platform="${origin}"`);
    const userToken = steps.nth(2).locator('div#user-token');
    await expect(userToken).toBeVisible();
    await expect(userToken.locator('span#user-token-account')).toHaveText(picsureUser.email || '');
    const downloadButton = page.getByRole('button', { name: 'Download as CSV' });
    await expect(downloadButton).toHaveCount(1);
    await expect(downloadButton).toBeEnabled();
    await expect(
      steps.last().locator('xpath=following::button[normalize-space()="Download as CSV"]'),
    ).toHaveCount(1);

    const doneButton = page.getByTestId('ui-stepper-complete');
    await expect(doneButton).toBeVisible();
    await doneButton.click();
    await expect(page).toHaveURL('/explorer');
  });

  test('Adds filters to select field for QueryV3', async ({ page }) => {
    const conceptPaths = mockData.content.map((row) => row.conceptPath);
    const addedFilterConcept = conceptPaths[0];
    const addedExportConcept = conceptPaths[1];
    const expectedSelectFields = [addedExportConcept, addedFilterConcept];
    await setupExportPageAndAddFilterAndExport(page);
    await expect(page).toHaveURL('/explorer/export');
    const nextButton = page.getByTestId('ui-stepper-next');

    // Review Cohort Details
    await nextButton.click();

    // Tree Step
    await nextButton.click();

    // Data Format
    await page.getByLabel('Name your dataset').fill('test-dataset');
    await mockDatasetSave(page);
    await expect(nextButton).toBeEnabled();
    const submitted = page.waitForRequest(queryPath);
    await page.route(queryPath, (route: Route) => {
      const request = route.request().postDataJSON();
      const selects: string[] = request?.query?.select || [];
      const allFiltersInSelect = expectedSelectFields.every((concept) => selects.includes(concept));

      if (allFiltersInSelect) {
        return route.fulfill({ json: newDatasetResponse });
      }
      return route.abort('Query did not include filter concept paths in QueryV3 select files');
    });

    await nextButton.click();
    await submitted;
  });

  test('System fields from config appear on export page', async ({ page }) => {
    await setupExportPageAndAddFilterAndExport(page);
    await expect(page).toHaveURL('/explorer/export');

    const tableBody = page.locator('tbody');
    await expect(tableBody).toBeVisible();

    // Patient ID is always shown as a hardcoded display row
    await expect(tableBody.getByText('Patient ID', { exact: true })).toBeVisible();
    // System fields configured via VITE_EXPORT_SYSTEM_FIELDS in .env.test (_consents)
    await expect(tableBody.getByText('_consents', { exact: true })).toBeVisible();
  });

  test('System fields are included in query select on submit', async ({ page }) => {
    await setupExportPageAndAddFilterAndExport(page);
    await expect(page).toHaveURL('/explorer/export');
    const nextButton = page.getByTestId('ui-stepper-next');

    // Step through to Data Format
    await nextButton.click(); // Review Cohort Details
    await nextButton.click(); // Tree Step
    await page.getByLabel('Name your dataset').fill('test-dataset');
    await mockDatasetSave(page);

    // Intercept the query request to verify system fields are included
    let capturedQuery: { query: { select: string[] } } | null = null;
    await page.route(queryPath, async (route: Route) => {
      const request = route.request();
      capturedQuery = request.postDataJSON();
      await route.fulfill({ json: newDatasetResponse });
    });

    await nextButton.click(); // Submit query
    await expect.poll(() => capturedQuery).not.toBeNull();

    // Verify the captured query contains the system fields but NOT patient_id, and no sample flag
    expect(capturedQuery!.query.select).not.toContain('\\patient_id\\');
    expect(capturedQuery!.query.select).toContain('\\_consents\\');
    expect(capturedQuery!.query).not.toHaveProperty('sample');
  });

  test('shows a loading message while the dataset ID is created', async ({ page }) => {
    await setupExportPageAndAddFilterAndExport(page);
    const nextButton = page.getByTestId('ui-stepper-next');
    await nextButton.click(); // Review Cohort Details
    await nextButton.click(); // Tree Step
    await page.getByLabel('Name your dataset').fill('test-dataset');
    await mockDatasetSave(page);

    let releaseQuery = () => {};
    const queryHeld = new Promise<void>((resolve) => (releaseQuery = resolve));
    await page.route(queryPath, async (route: Route) => {
      await queryHeld;
      await route.fulfill({ json: newDatasetResponse });
    });

    await nextButton.click(); // Submit query

    await expect(
      page.getByRole('status').filter({ hasText: 'Creating dataset ID…' }),
    ).toBeVisible();
    await expect(page.getByLabel('Name your dataset')).toBeDisabled();
    await expect(nextButton).toBeDisabled();
    releaseQuery();
    await expect(page.locator('header.step-header')).toHaveText(
      'Start Analysis: Follow these three steps to start your analysis.',
    );
  });

  test('shows a retry message while a failed dataset ID request is retried', async ({ page }) => {
    await setupExportPageAndAddFilterAndExport(page);
    const nextButton = page.getByTestId('ui-stepper-next');
    await nextButton.click(); // Review Cohort Details
    await nextButton.click(); // Tree Step
    await page.getByLabel('Name your dataset').fill('test-dataset');
    await mockDatasetSave(page);

    let attempts = 0;
    let releaseRetry = () => {};
    const retryHeld = new Promise<void>((resolve) => (releaseRetry = resolve));
    await page.route(queryPath, async (route: Route) => {
      attempts++;
      if (attempts === 1) {
        await route.fulfill({ status: 500 });
        return;
      }
      await retryHeld;
      await route.fulfill({ json: newDatasetResponse });
    });

    await nextButton.click(); // Submit query

    await expect(
      page.getByRole('status').filter({
        hasText: "Something's taking longer than usual. We are still working on it…",
      }),
    ).toBeVisible();
    releaseRetry();
    await expect(page.locator('header.step-header')).toHaveText(
      'Start Analysis: Follow these three steps to start your analysis.',
    );
    expect(attempts).toBe(2);
  });

  async function setupExportPageWithSampleIdMocks(page: Page) {
    // Mock data for genomic concepts
    const genomicConceptsResponse = {
      totalPages: 1,
      totalElements: 2,
      pageable: {
        pageNumber: 0,
        pageSize: 10000,
        sort: { unsorted: true, sorted: false, empty: true },
        offset: 0,
        unpaged: false,
        paged: true,
      },
      numberOfElements: 2,
      first: true,
      last: true,
      size: 10000,
      content: [
        {
          conceptPath: '\\GENOMIC\\SAMPLE_ID\\Study1\\',
          name: 'SAMPLE_ID_Study1',
          display: 'Sample ID - Study 1',
          dataset: 'genomic_data',
          allowFiltering: true,
          studyAcronym: 'GS1',
          description: 'Genomic sample identifier for Study 1',
          values: [],
          children: null,
          meta: null,
          type: 'Categorical',
        },
        {
          conceptPath: '\\GENOMIC\\SAMPLE_ID\\Study2\\',
          name: 'SAMPLE_ID_Study2',
          display: 'Sample ID - Study 2',
          dataset: 'genomic_data',
          allowFiltering: true,
          studyAcronym: 'GS2',
          description: 'Genomic sample identifier for Study 2',
          values: [],
          children: null,
          meta: null,
          type: 'Categorical',
        },
      ],
    };

    // Cross-count response showing both concepts have data
    const crossCountResponse: Record<string, number> = {
      '\\GENOMIC\\SAMPLE_ID\\Study1\\': 100,
      '\\GENOMIC\\SAMPLE_ID\\Study2\\': 150,
    };

    await setupExportPageAndAddFilterAndExport(page);
    await expect(page).toHaveURL('/explorer/export');

    // Now set up mocks for the sample IDs checkbox AFTER the page is loaded
    await page.unroute(countResultPath);
    await mockQuerySync(page, { CROSS_COUNT: crossCountResponse, COUNT: '9999' });

    // Mock the genomic concepts search (page_size=10000 is used for sample IDs)
    await page.route(searchResultPathForSampleIds, async (route) => {
      await route.fulfill({ json: genomicConceptsResponse });
    });
  }

  test('Sample IDs checkbox adds genomic concepts to exports and query', async ({ page }) => {
    await setupExportPageWithSampleIdMocks(page);

    // Find and click the sample IDs checkbox
    const sampleIdsCheckbox = page.getByTestId('export-sample-ids-checkbox');
    await expect(sampleIdsCheckbox).toBeVisible();
    await expect(sampleIdsCheckbox).not.toBeChecked();
    await sampleIdsCheckbox.click();

    // Wait for the loading to complete and verify checkbox is checked
    await expect(sampleIdsCheckbox).toBeChecked({ timeout: 10000 });

    // Verify the sample ID rows appear in the table
    const tableBody = page.locator('tbody');
    await expect(tableBody).toBeVisible();
    await expect(tableBody.getByText('Genomic sample identifier for Study 1')).toBeVisible({
      timeout: 10000,
    });
    await expect(tableBody.getByText('Genomic sample identifier for Study 2')).toBeVisible({
      timeout: 10000,
    });

    // Now navigate to Data Format and capture the query
    const nextButton = page.getByTestId('ui-stepper-next');
    await nextButton.click(); // Review -> Tree Step
    await nextButton.click(); // Tree Step -> Data Format
    await page.getByLabel('Name your dataset').fill('test-dataset');
    await mockDatasetSave(page);

    // Intercept the query request to verify sample IDs are included
    let capturedQuery: { query: { select: string[] } } | null = null;
    await page.route(queryPath, async (route) => {
      const request = route.request();
      capturedQuery = request.postDataJSON();
      await route.fulfill({ json: newDatasetResponse });
    });

    await nextButton.click(); // Data Format -> submits the query
    await expect.poll(() => capturedQuery).not.toBeNull();

    // Verify the captured query contains the sample ID fields
    expect(capturedQuery!.query.select).toContain('\\GENOMIC\\SAMPLE_ID\\Study1\\');
    expect(capturedQuery!.query.select).toContain('\\GENOMIC\\SAMPLE_ID\\Study2\\');
  });

  test('Sample ID rows persist after navigating forward and back', async ({ page }) => {
    await setupExportPageWithSampleIdMocks(page);
    const sampleIdsCheckbox = page.getByTestId('export-sample-ids-checkbox');
    await sampleIdsCheckbox.click();
    await expect(sampleIdsCheckbox).toBeChecked();
    const tableBody = page.locator('tbody');
    await expect(tableBody.getByText('Sample ID - Study 1')).toBeVisible();

    await page.getByTestId('ui-stepper-next').click();
    await expect(sampleIdsCheckbox).toBeHidden();
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    await expect(sampleIdsCheckbox).toBeChecked();
    await expect(tableBody.getByText('Sample ID - Study 1')).toBeVisible();
    await expect(tableBody.getByText('Sample ID - Study 2')).toBeVisible();

    await sampleIdsCheckbox.click();
    await expect(sampleIdsCheckbox).not.toBeChecked();
    await expect(tableBody.getByRole('cell', { name: 'Patient ID', exact: true })).toBeVisible();
    await expect(tableBody.getByText('Sample ID - Study 1')).toBeHidden();
    await expect(tableBody.getByText('Sample ID - Study 2')).toBeHidden();
  });

  test('Unchecked sample ID rows stay removed after navigating forward and back', async ({
    page,
  }) => {
    await setupExportPageWithSampleIdMocks(page);
    const sampleIdsCheckbox = page.getByTestId('export-sample-ids-checkbox');
    await sampleIdsCheckbox.click();
    await expect(sampleIdsCheckbox).toBeChecked();

    // Re-enter the export page so the sample IDs are already exported when it loads
    await page.getByTestId('ui-page-back').click();
    await page.locator('button#results-export-open').click();
    await expect(sampleIdsCheckbox).toBeChecked();
    const tableBody = page.locator('tbody');
    await expect(tableBody.getByText('Sample ID - Study 1')).toBeVisible();

    await sampleIdsCheckbox.click();
    await expect(sampleIdsCheckbox).not.toBeChecked();
    await page.getByTestId('ui-stepper-next').click();
    await expect(sampleIdsCheckbox).toBeHidden();
    await page.getByRole('button', { name: 'Back', exact: true }).click();

    await expect(sampleIdsCheckbox).not.toBeChecked();
    await expect(tableBody.getByRole('cell', { name: 'Patient ID', exact: true })).toBeVisible();
    await expect(tableBody.getByText('Sample ID - Study 1')).toBeHidden();
    await expect(tableBody.getByText('Sample ID - Study 2')).toBeHidden();
  });

  async function startAnalysisWith(page: Page, datasetName: string, status: object) {
    await setupExportPageAndAddFilterAndExport(page);
    const nextButton = page.getByTestId('ui-stepper-next');
    await nextButton.click(); // Review Cohort Details -> Tree Step
    await nextButton.click(); // Tree Step -> Data Format
    await page.getByLabel('Name your dataset').fill(datasetName);
    await mockApiSuccess(page, queryPath, newDatasetResponse);
    await mockApiSuccess(page, `*/**/picsure/operations/dataset/named`, newDatasetResponse);
    await mockApiSuccessByMethod(
      page,
      `${queryPath}/${newDatasetResponse.picsureResultId}/status`,
      'GET',
      status,
    );
    await nextButton.click(); // -> Start Analysis
  }

  test('a failed export says so', async ({ page }) => {
    await startAnalysisWith(page, 'test-dataset', { ...availableDatasetResponse, status: 'ERROR' });

    await expect(page.getByTestId('ui-error-alert')).toContainText(
      'Export failed with status: ERROR',
    );
  });

  test('an invalid dataset name says why it was refused and stays on Data Format', async ({
    page,
  }) => {
    await startAnalysisWith(page, 'bad@name', availableDatasetResponse);

    await expect(page.getByTestId('ui-error-alert')).toContainText(
      'Name can only contain letters, numbers',
    );
    await expect(page.locator('header.step-header')).toHaveText('Choose a Data Format:');
    await expect(page.getByTestId('ui-stepper-next')).toBeEnabled();
  });

  test('a sample export sends the sample flag, and the format radios follow the arrow keys', async ({
    page,
  }) => {
    await mockApiConfig(page, {
      features: [...baseExportFeatures, { name: 'SAMPLE_DATASET', value: 'true' }],
      settings: baseExportSettings,
    });
    await setupExportPageAndAddFilterAndExport(page);
    const nextButton = page.getByTestId('ui-stepper-next');
    await nextButton.click(); // Review Cohort Details -> Tree Step
    await nextButton.click(); // Tree Step -> Data Format

    const csv = page.getByTestId('export-type-csv');
    await expect(csv).toBeChecked();
    await csv.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('export-type-pfb')).toBeChecked();
    await expect(page.getByTestId('format-preview')).toContainText('Data dictionary');

    const sample = page.getByRole('radio', { name: 'Sample Dataset' });
    await sample.locator('..').click();
    await expect(sample).toBeChecked();
    await expect(page.getByTestId('format-preview-sentence')).toContainText(
      '100 participants (sample)',
    );
    await page.getByLabel('Name your dataset').fill('test-dataset');
    let capturedQuery: { query: { expectedResultType: string; sample?: boolean } } | null = null;
    await page.route(queryPath, async (route: Route) => {
      capturedQuery = route.request().postDataJSON();
      await route.fulfill({ json: newDatasetResponse });
    });
    await mockDatasetSave(page);

    await nextButton.click();

    await expect(page.locator('header.step-header')).toHaveText(
      'Start Analysis: Follow these two steps to start your analysis.',
    );
    expect(capturedQuery!.query.sample).toBe(true);
    expect(capturedQuery!.query.expectedResultType).toBe('DATAFRAME_PFB');
  });

  async function navigateToStartAnalysis(page: Page) {
    await setupExportPageAndAddFilterAndExport(page);
    const nextButton = page.getByTestId('ui-stepper-next');

    await nextButton.click(); // Review Cohort Details -> Tree Step
    await nextButton.click(); // Tree Step -> Data Format

    await page.getByLabel('Name your dataset').fill('test-dataset');
    await mockApiSuccess(page, queryPath, newDatasetResponse);
    await mockDatasetSave(page);
    await nextButton.click(); // -> Start Analysis
  }

  test('CONFIRM_DOWNLOAD=true opens a confirmation modal before downloading', async ({ page }) => {
    // Given
    await mockApiConfig(page, {
      features: [...baseExportFeatures, { name: 'CONFIRM_DOWNLOAD', value: 'true' }],
      settings: baseExportSettings,
    });
    await navigateToStartAnalysis(page);
    const downloadButton = page.getByRole('button', { name: 'Download as CSV' });
    await expect(downloadButton).toBeVisible();
    const downloadResult = page.waitForEvent('download', { timeout: 2000 }).catch(() => null);

    // When
    await downloadButton.click();

    // Then
    const modal = page.getByRole('dialog');
    await expect(modal).toBeVisible();
    await expect(modal.getByTestId('ui-modal-header')).toContainText(
      'Are you sure you want to download data?',
    );
    expect(await downloadResult).toBeNull();
  });

  test('CONFIRM_DOWNLOAD=false downloads without a confirmation modal', async ({ page }) => {
    // Given
    await mockApiConfig(page, {
      features: [...baseExportFeatures, { name: 'CONFIRM_DOWNLOAD', value: 'false' }],
      settings: baseExportSettings,
    });
    await navigateToStartAnalysis(page);
    await mockApiSuccessByMethod(
      page,
      `${queryPath}/${newDatasetResponse.picsureResultId}/result`,
      'GET',
      'csv,data',
    );
    const downloadButton = page.getByRole('button', { name: 'Download as CSV' });
    await expect(downloadButton).toBeVisible();
    const resultRequest = page.waitForRequest((request) => request.url().endsWith('/result'));

    // When
    const [download] = await Promise.all([page.waitForEvent('download'), downloadButton.click()]);

    // Then
    const request = await resultRequest;
    expect(request.method()).toBe('GET');
    expect(request.postData()).toBeNull();
    expect(download).toBeTruthy();
    await expect(page.getByRole('dialog')).not.toBeVisible();
  });
});

test.describe('Export journeys', () => {
  type SubmittedQuery = { query: { expectedResultType: string; sample?: boolean } };
  const statusPath = `${queryPath}/${newDatasetResponse.picsureResultId}/status`;
  const resultPath = `${queryPath}/${newDatasetResponse.picsureResultId}/result`;
  const unavailable = { status: 503, json: { errorType: 'service_unavailable' } };
  const notReady = { status: 409, json: { errorType: 'result_not_ready' } };

  test.beforeEach(async ({ page }) => {
    await mockApiConfig(page, { features: baseExportFeatures, settings: baseExportSettings });
  });

  /** Mocks the export config with these features switched on. */
  function withFeatures(page: Page, ...names: string[]) {
    return mockApiConfig(page, {
      features: [
        ...baseExportFeatures.filter(({ name }) => !names.includes(name)),
        ...names.map((name) => ({ name, value: 'true' })),
      ],
      settings: baseExportSettings,
    });
  }

  async function goToDataFormat(page: Page, count?: number) {
    await setupExportPageAndAddFilterAndExport(page, false, count);
    const nextButton = page.getByTestId('ui-stepper-next');
    await nextButton.click(); // Review Cohort Details -> Tree Step
    await nextButton.click(); // Tree Step -> Data Format
    await expect(page.locator('header.step-header')).toHaveText('Choose a Data Format:');
  }

  /** Names the dataset and submits it, answering the query and recording what it sent. */
  async function submitDataset(page: Page) {
    const submitted: SubmittedQuery[] = [];
    await page.route(queryPath, async (route: Route) => {
      submitted.push(route.request().postDataJSON());
      await route.fulfill({ json: newDatasetResponse });
    });
    await mockDatasetSave(page);
    await page.getByLabel('Name your dataset').fill('test-dataset');
    await page.getByTestId('ui-stepper-next').click();
    return submitted;
  }

  test('a time series export submits DATAFRAME_TIMESERIES and shows three steps', async ({
    page,
  }) => {
    // Given
    await withFeatures(page, 'EXPORT_TIMESERIES');
    await goToDataFormat(page);

    // When
    await page.getByTestId('export-type-timeseries').locator('..').click();
    await expect(page.getByTestId('export-type-timeseries')).toBeChecked();
    const submitted = await submitDataset(page);

    // Then
    await expect(page.locator('header.step-header')).toHaveText(
      'Start Analysis: Follow these three steps to start your analysis.',
    );
    await expect(page.getByTestId('analysis-step')).toHaveCount(3);
    await expect(page.getByTestId('export-dataset-data')).toContainText(
      'Time series · Full Dataset',
    );
    expect(submitted.map(({ query }) => query.expectedResultType)).toEqual([
      'DATAFRAME_TIMESERIES',
    ]);
  });

  test('a sample CSV export sends the sample flag and Start Analysis counts the sample', async ({
    page,
  }) => {
    // Given: 9,999 participants, sampled down to the default 100
    await withFeatures(page, 'SAMPLE_DATASET');
    await goToDataFormat(page);

    // When
    const sample = page.getByRole('radio', { name: 'Sample Dataset' });
    await sample.locator('..').click();
    await expect(sample).toBeChecked();
    const submitted = await submitDataset(page);

    // Then
    await expect(page.locator('header.step-header')).toHaveText(
      'Start Analysis: Follow these three steps to start your analysis.',
    );
    await expect(page.getByTestId('export-dataset-data')).toContainText(
      'Data Frame or CSV · Sample Dataset (100 participants)',
    );
    await expect(page.locator('#export-summary-participants')).toHaveText('100');
    const variables = Number(await page.locator('#export-summary-variables').textContent());
    await expect(page.locator('#export-summary-data-points')).toHaveText(
      (100 * variables).toLocaleString('en-US'),
    );
    expect(submitted).toEqual([
      { query: expect.objectContaining({ expectedResultType: 'DATAFRAME', sample: true }) },
    ]);
  });

  test('a sample of a small cohort says it is the whole cohort', async ({ page }) => {
    // Given
    await withFeatures(page, 'SAMPLE_DATASET');
    await goToDataFormat(page, 42);
    const notice = page.getByTestId('export-amount').getByRole('status');
    await expect(notice).toHaveCount(0);

    // When
    await page.getByRole('radio', { name: 'Sample Dataset' }).locator('..').click();

    // Then
    await expect(notice).toContainText(
      'Your cohort has 42 participants, so a sample would be your whole cohort.',
    );
  });

  test('a PFB export downloads its file and finishes with Done', async ({ page }) => {
    // Given
    await goToDataFormat(page);
    await page.getByTestId('export-type-pfb').locator('..').click();
    await expect(page.getByTestId('export-type-pfb')).toBeChecked();
    const submitted = await submitDataset(page);
    await expect(page.locator('header.step-header')).toHaveText(
      'Start Analysis: Follow these two steps to start your analysis.',
    );
    await mockApiSuccessByMethod(page, resultPath, 'GET', 'pfb,data');

    // When
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download as PFB' }).click(),
    ]);
    await page.getByTestId('ui-stepper-complete').click();

    // Then
    expect(download.suggestedFilename()).toBe('pic-sure-data.avro');
    expect(submitted.map(({ query }) => query.expectedResultType)).toEqual(['DATAFRAME_PFB']);
    await expect(page).toHaveURL('/explorer');
  });

  test('a submit answered 503 twice, and a status not ready then 503, still reaches a ready export', async ({
    page,
  }) => {
    // Given: two 503s, more than the stepper's one generic retry could get past
    await goToDataFormat(page);
    await mockDatasetSave(page);
    let submits = 0;
    await page.route(queryPath, (route: Route) =>
      route.fulfill(submits++ < 2 ? unavailable : { json: newDatasetResponse }),
    );
    const statuses = [
      { json: newDatasetResponse },
      unavailable,
      { json: availableDatasetResponse },
    ];
    let statusCalls = 0;
    await page.route(statusPath, (route: Route) =>
      route.fulfill(statuses[Math.min(statusCalls++, statuses.length - 1)]),
    );

    // When
    await page.getByLabel('Name your dataset').fill('test-dataset');
    await page.getByTestId('ui-stepper-next').click();

    // Then: the backoff waits about 1s and 2s between submits, and 0.5s and 1s between polls
    await expect(page.getByRole('button', { name: 'Download as CSV' })).toBeEnabled({
      timeout: 15_000,
    });
    await expect(page.getByTestId('ui-stepper-complete')).toBeEnabled();
    await expect(page.getByTestId('ui-error-alert')).toHaveCount(0);
    expect(submits).toBe(3);
    expect(statusCalls).toBe(3);
  });

  for (const [answer, response] of [
    ['409 not ready', notReady],
    ['503 unavailable', unavailable],
  ] as const) {
    test(`a download answered ${answer} waits for the export and then downloads`, async ({
      page,
    }) => {
      // Given
      await goToDataFormat(page);
      await submitDataset(page);
      await expect(page.getByRole('button', { name: 'Download as CSV' })).toBeEnabled();
      // The file is there only once the status has been asked again after the refusal
      let reads = 0;
      let pollsAfterRefusal = 0;
      await page.route(statusPath, (route: Route) => {
        if (reads > 0) pollsAfterRefusal++;
        return route.fulfill({ json: availableDatasetResponse });
      });
      await page.route(resultPath, (route: Route) =>
        route.fulfill(
          reads++ === 0 ? response : pollsAfterRefusal > 0 ? { body: 'csv,data' } : notReady,
        ),
      );

      // When
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download as CSV' }).click(),
      ]);

      // Then
      expect(download.suggestedFilename()).toBe('pic-sure-data.csv');
      expect(reads).toBe(2);
      expect(pollsAfterRefusal).toBe(1);
      await expect(page.getByTestId('toast-root')).toHaveCount(0);
    });
  }

  test('an export re-run after a consent change says access changed since the last run', async ({
    page,
  }) => {
    // Given: the status reports a re-run for a consent change, after one on 15 January 2026
    await goToDataFormat(page);
    await mockApiSuccess(page, queryPath, newDatasetResponse);
    await mockDatasetSave(page);
    await mockApiSuccessByMethod(page, statusPath, 'GET', {
      ...availableDatasetResponse,
      lastRunTrigger: 'CONSENT_CHANGE',
      lastRunAt: Date.UTC(2026, 11, 1, 12),
      previousRunAt: Date.UTC(2026, 0, 15, 12),
    });

    // When
    await page.getByLabel('Name your dataset').fill('test-dataset');
    await page.getByTestId('ui-stepper-next').click();

    // Then
    await expect(page.getByTestId('export-access-changed')).toContainText(
      'Your data access has changed since 15 January 2026',
    );
    await expect(page.getByRole('button', { name: 'Download as CSV' })).toBeEnabled();
  });
});

test.describe('Export from a saved dataset', () => {
  const saved = datasets[0];
  const storedQuery = JSON.parse(saved.query.query).query;
  const namedDatasetPath = '*/**/picsure/operations/dataset/named';

  test.beforeEach(async ({ page }) => {
    await mockApiConfig(page, {
      features: baseExportFeatures,
      settings: baseExportSettings,
    });
  });

  test('opens at Data Format with the name locked, submits only the stored query, and leaves Explore as it was', async ({
    page,
  }) => {
    // Given: an Explore cohort with a filter, and a saved dataset with another one
    await setupExportPageAndAddFilterAndExport(page);
    const exploreFilters = await page.evaluate(() => sessionStorage.getItem('filterTree'));
    expect(JSON.parse(exploreFilters ?? '{}').children[0].id).toBe(mockData.content[0].conceptPath);
    await mockApiSuccess(page, `${namedDatasetPath}/${saved.uuid}`, saved);
    await mockApiFail(page, `${conceptsDetailPath}/STUDY123`, 'failed');
    await mockDatasetSave(page);
    const submitted: unknown[] = [];
    await page.route(queryPath, async (route: Route) => {
      submitted.push(route.request().postDataJSON());
      await route.fulfill({ json: newDatasetResponse });
    });
    const namedDatasetWrites: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/dataset/named') && request.method() !== 'GET') {
        namedDatasetWrites.push(`${request.method()} ${request.url()}`);
      }
    });
    await page.goto(`/dataset/${saved.uuid}`);
    await userIsLoggedIn(page);

    // When
    await expect(async () => {
      await page.getByTestId('dataset-export').click();
      await expect(page).toHaveURL(new RegExp(`/explorer/export\\?dataset=${saved.uuid}$`));
    }).toPass();

    // Then: Data Format, with the dataset's name locked
    const header = page.locator('header.step-header');
    await expect(header).toHaveText('Choose a Data Format:');
    const name = page.getByLabel('Name your dataset');
    await expect(name).toHaveValue(saved.name);
    await expect(name).toHaveAttribute('readonly');
    await expect(page.getByText('This export is added to your saved dataset.')).toBeVisible();
    await expect(page.getByTestId('ui-page-back')).toHaveText('Back to Dataset');

    // Back reaches the saved cohort's details
    await page.getByTestId('ui-stepper-back').click();
    await expect(header).toHaveText('Review Cohort Details:');
    await expect(page.getByTestId('export-sample-ids-checkbox')).toHaveCount(0);
    await page.getByTestId('ui-stepper-next').click();
    await expect(header).toHaveText('Choose a Data Format:');

    await page.getByTestId('export-type-pfb').locator('..').click();
    await page.getByTestId('ui-stepper-next').click();

    await expect(header).toHaveText(
      'Start Analysis: Follow these two steps to start your analysis.',
    );
    await expect(page.getByTestId('export-dataset-name')).toHaveText(saved.name);
    await expect(page.getByTestId('export-dataset-id')).toContainText(
      newDatasetResponse.picsureResultId,
    );
    expect(submitted).toEqual([{ query: { ...storedQuery, expectedResultType: 'DATAFRAME_PFB' } }]);
    expect(namedDatasetWrites).toEqual([]);
    expect(await page.evaluate(() => sessionStorage.getItem('filterTree'))).toBe(exploreFilters);

    await page.getByTestId('ui-page-back').click();
    await expect(page).toHaveURL(new RegExp(`/dataset/${saved.uuid}$`));
  });

  test('holds a saved dataset that could not be counted at Data Format, and its warning goes back to the dataset', async ({
    page,
  }) => {
    // Given
    await mockApiSuccess(page, `${namedDatasetPath}/${saved.uuid}`, saved);
    await mockApiFail(page, countResultPath, 'failed');
    await mockApiFail(page, `${conceptsDetailPath}/**`, 'failed');

    // When
    await page.goto(`/explorer/export?dataset=${saved.uuid}`);
    await userIsLoggedIn(page);

    // Then
    await expect(page.locator('header.step-header')).toHaveText('Choose a Data Format:');
    const warning = page.getByTestId('export-format-error');
    await expect(warning).toContainText("We couldn't count the participants in your cohort");
    await expect(page.getByTestId('ui-stepper-next')).toBeDisabled();
    await warning.getByRole('button', { name: 'Back' }).click();
    await expect(page).toHaveURL(new RegExp(`/dataset/${saved.uuid}$`));
  });

  test('holds a saved cohort that now counts nobody at Data Format and says why', async ({
    page,
  }) => {
    // Given
    await mockApiSuccess(page, `${namedDatasetPath}/${saved.uuid}`, saved);
    await mockApiSuccess(page, countResultPath, 0);
    await mockApiFail(page, `${conceptsDetailPath}/**`, 'failed');

    // When
    await page.goto(`/explorer/export?dataset=${saved.uuid}`);
    await userIsLoggedIn(page);

    // Then
    await expect(page.locator('header.step-header')).toHaveText('Choose a Data Format:');
    await expect(page.getByTestId('export-no-participants')).toContainText(
      'No participants matched. You no longer have access to the studies this cohort was built from.',
    );
    await expect(page.locator('#export-summary-participants')).toHaveText('0');
    await expect(page.getByTestId('ui-stepper-next')).toBeDisabled();
  });
});
