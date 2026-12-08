import { expect, type Route, type BrowserContext, type Page } from '@playwright/test';
import { test, mockApiSuccess, mockApiFail, mockApiConfig } from '../custom-context';
import {
  datasets as mockData,
  datasetDetails,
  facetsResponse,
  facetResultPath,
  conceptTreePath,
  conceptsDetailPath,
  mockConsents,
  mockToken,
  picsureUser,
  userTypes,
} from '../../support/mock-data';
import { expectUniqueIds, reloadStateWithoutAccess, userIsLoggedIn } from '../utils';

const datasetPath = '*/**/picsure/operations/dataset/named';

test.use({ storageState: 'tests/end-to-end/.auth/generalUser.json' });

function mockDictionaryAPI(
  context: BrowserContext | Page,
  route: string,
  data: Record<string, unknown>,
) {
  const error = {
    status: 404,
    contentType: 'application/json',
    body: JSON.stringify({ error: 'request has undefined post body' }),
  };
  return context.route(route, (route: Route) => {
    const buffer = route.request().postDataBuffer();
    if (buffer === null) {
      return route.fulfill(error);
    }

    const result = data[buffer.toString('utf-8')];
    return route.fulfill(
      result
        ? { status: 200, contentType: 'application/json', body: JSON.stringify(result) }
        : error,
    );
  });
}

test.beforeEach(async ({ page }) => {
  await mockApiConfig(page);
  await mockDictionaryAPI(page, `${conceptsDetailPath}/*`, datasetDetails.concepts);
  await mockDictionaryAPI(page, `${conceptTreePath}/*`, datasetDetails.tree);
  await mockApiSuccess(page, facetResultPath, facetsResponse);
  await mockApiSuccess(page, '*/**/picsure/hpds/auth/query/sync', '9999');
});

test.describe('dataset', () => {
  test('Shows active datasets table', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // Then
    await expect(page.getByTestId('dataset-active-table')).toBeVisible();
    await expect(page.getByText(mockData[0].query.uuid, { exact: true })).toBeVisible();
  });
  test('Should not show archived datasets table on page load', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // Then
    await expect(page.getByTestId('dataset-archived-table')).not.toBeVisible();
    await expect(page.getByText(mockData[1].query.uuid, { exact: true })).not.toBeVisible();
  });
  test('Shows archived datasets on archive toggle button press', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // When
    const toggleButton = page.getByTestId('dataset-toggle-archive');
    await toggleButton.click();

    // Then
    await expect(page.getByTestId('dataset-toggle-archive')).toBeVisible();
    await expect(page.getByText(mockData[1].query.uuid, { exact: true })).toBeVisible();
    await expectUniqueIds(page);
  });
  test('Copy button displays popup msg', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // When
    const copyBtn = page.getByTestId(`dataset-query-copy-${mockData[0].query.uuid}-trigger`);
    await copyBtn.click();

    // Then
    await expect(page.getByTestId(`dataset-query-copy-${mockData[0].query.uuid}`)).toBeVisible();
  });
  test('Archive button press moves item to archived', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, {
      ...mockData[0],
      archived: true,
    });
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // When
    const archiveButton = page.getByTestId(`dataset-action-archive-${mockData[0].uuid}`);
    await archiveButton.click();

    const toggleButton = page.getByTestId('dataset-toggle-archive');
    await toggleButton.click();

    // Then
    await expect(page.getByText(mockData[0].query.uuid, { exact: true })).toBeVisible();
  });
  test('Restore button press moves item to active', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await mockApiSuccess(page, `${datasetPath}/${mockData[1].uuid}`, {
      ...mockData[1],
      archived: false,
    });
    await page.goto('/dataset');
    await userIsLoggedIn(page);
    const toggleButton = page.getByTestId('dataset-toggle-archive');
    await toggleButton.click();

    // When
    const restoreButton = page.getByTestId(`dataset-action-restore-${mockData[1].uuid}`);
    await restoreButton.click();
    await toggleButton.click();

    // Then
    await expect(page.getByText(mockData[1].query.uuid, { exact: true })).toBeVisible();
  });
  test('Keyboard: arrow keys move row focus and Enter opens the dataset page', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // When
    const table = page.getByTestId('dataset-active-table');
    const firstRow = table.locator('tr[id^="dataset-active-table-row-"]').first();
    await expect(firstRow).toBeVisible();
    await firstRow.focus();

    // Then: a single-row, single-page table does not move or wrap at the edges
    await page.keyboard.press('ArrowDown');
    await expect(firstRow).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(firstRow).toBeFocused();

    // When
    await page.keyboard.press('Enter');

    // Then
    await page.waitForURL(/\/dataset\/.+/);
  });
  test('Keyboard: ArrowDown from a sort header enters the grid', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await page.goto('/dataset');
    await userIsLoggedIn(page);
    const table = page.getByTestId('dataset-active-table');
    const firstRow = table.locator('tr[id^="dataset-active-table-row-"]').first();
    await expect(firstRow).toBeVisible();

    // When
    await table.getByRole('button', { name: 'Dataset', exact: true }).focus();
    await page.keyboard.press('ArrowDown');

    // Then
    await expect(firstRow).toBeFocused();
  });
  test('Keyboard: "d" shortcut archives the focused dataset row', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, {
      ...mockData[0],
      archived: true,
    });
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // When
    const archiveButton = page.getByTestId(`dataset-action-archive-${mockData[0].uuid}`);
    await expect(archiveButton).toBeVisible();
    const row = page.locator('tr[id^="dataset-active-table-row-"]', { has: archiveButton }).first();
    await row.focus();
    await page.keyboard.press('d');
    await page.getByTestId('dataset-toggle-archive').click();

    // Then
    await expect(page.getByTestId(`dataset-action-restore-${mockData[0].uuid}`)).toBeVisible();
  });
  test('Rows show the exported formats', async ({ page }) => {
    // Given
    const exported = {
      ...mockData[0],
      queries: [
        { queryId: 'q-full', sample: false, resultType: 'DATAFRAME' },
        { queryId: 'q-sample', sample: true, resultType: 'DATAFRAME_PFB' },
      ],
    };
    await mockApiSuccess(page, datasetPath, [exported, mockData[1]]);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // Then
    const formats = page.getByTestId('dataset-active-table').getByRole('list', { name: 'Formats' });
    await expect(formats.getByRole('listitem')).toHaveText(['Data frame (CSV)', 'Sample · PFB']);
  });
  test('Rows without exports say so', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // Then
    await expect(page.getByTestId('dataset-active-table')).toContainText('Not exported yet');
  });
  test('Open button navigates to dataset detail page', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    await page.evaluate(() => Object.assign(window, { sameDocument: true }));

    // When
    await expect(async () => {
      await page.getByTestId(`dataset-action-open-${mockData[0].uuid}`).click();
      await expect(page).toHaveURL(new RegExp(`/dataset/${mockData[0].uuid}`), { timeout: 1000 });
    }).toPass();

    // Then: the app routed in place rather than reloading the page
    await expect(page.getByTestId('dataset-summary-container')).toBeVisible();
    expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
  });
  test('Rows fit a 400px window: the table scrolls in its wrapper, the page does not', async ({
    page,
  }) => {
    // Given
    await page.setViewportSize({ width: 400, height: 800 });
    await mockApiSuccess(page, datasetPath, mockData);
    await page.goto('/dataset');
    await userIsLoggedIn(page);
    const table = page.getByTestId('dataset-active-table');
    await expect(table).toBeVisible();

    // Then
    const wrapper = table.locator('xpath=..');
    const box = await wrapper.boundingBox();
    expect(box && box.x + box.width).toBeLessThanOrEqual(400);
    const appPage = page.locator('#app-page');
    expect(await appPage.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);

    // When
    const open = page.getByTestId(`dataset-action-open-${mockData[0].uuid}`);
    await open.scrollIntoViewIfNeeded();

    // Then
    await expect(open).toBeInViewport();
  });
  test('Points a first-time user to Explore', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, []);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // Then
    await expect(page.getByText('You have not saved a dataset yet.')).toBeVisible();
    await expect(page.getByTestId('dataset-active-table')).not.toBeVisible();

    // When
    await page.getByRole('link', { name: 'Go to Explore' }).click();

    // Then
    await expect(page).toHaveURL(/\/explorer/);
  });
  test('Error message on api error', async ({ page }) => {
    // Given
    await mockApiFail(page, datasetPath, 'accessdenied');
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // Then
    await expect(page.getByTestId('ui-error-alert')).toBeVisible();
  });
  test('Active table shows dataset name', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // Then
    await expect(page.getByText(mockData[0].name, { exact: true })).toBeVisible();
  });
  test('Toggle button shows "Show deleted datasets" on page load', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // Then
    await expect(page.getByTestId('dataset-toggle-archive')).toHaveText('Show deleted datasets');
  });
  test('Toggle button text changes to "Hide deleted datasets" after press', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // When
    await page.getByTestId('dataset-toggle-archive').click();

    // Then
    await expect(page.getByTestId('dataset-toggle-archive')).toHaveText('Hide deleted datasets');
  });
  test('Row click navigates to dataset detail page', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // When
    await page.getByText(mockData[0].name, { exact: true }).click();

    // Then
    await expect(page).toHaveURL(new RegExp(`/dataset/${mockData[0].uuid}`));
  });
  test('Dataset ID text click navigates to dataset detail page', async ({ page }) => {
    // Given
    await mockApiSuccess(page, datasetPath, mockData);
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // When
    await page.getByText(mockData[0].query.uuid, { exact: true }).click();

    // Then
    await expect(page).toHaveURL(new RegExp(`/dataset/${mockData[0].uuid}`));
  });
});
test.describe('Manage Datasets search, sort and access warnings', () => {
  /** Active datasets saved on different days, which the page lists newest first. */
  const saved = (uuid: string, name: string, queryId: string, day: number) => ({
    ...mockData[0],
    uuid,
    name,
    query: { ...mockData[0].query, uuid: queryId, startTime: Date.UTC(2026, 0, day, 12) },
  });
  const listed = [
    saved('aaaaaaaa-0000-0000-0000-000000000001', 'Obese adults', 'qid-obese-0001', 20),
    saved('aaaaaaaa-0000-0000-0000-000000000002', 'Diabetic markers', 'qid-diabetic-0002', 5),
    saved('aaaaaaaa-0000-0000-0000-000000000003', 'Smokers over 40', 'qid-smokers-0003', 12),
  ];
  const names = (page: Page) =>
    page.getByTestId('dataset-active-table').locator('a[data-testid^="dataset-name-"]');

  test.beforeEach(async ({ page }) => {
    await mockApiSuccess(page, datasetPath, listed);
    await page.goto('/dataset');
    await userIsLoggedIn(page);
    await expect(names(page)).toHaveText(['Obese adults', 'Smokers over 40', 'Diabetic markers']);
  });

  test('Search finds a dataset by name and by Dataset ID', async ({ page }) => {
    const search = page.getByLabel('Search table');

    await search.fill('diabetic markers');
    await expect(names(page)).toHaveText(['Diabetic markers']);

    await search.fill('qid-smokers-0003');
    await expect(names(page)).toHaveText(['Smokers over 40']);
  });

  test('The Dataset column sorts by saved date', async ({ page }) => {
    const sort = page
      .getByTestId('dataset-active-table')
      .getByRole('button', { name: 'Dataset', exact: true });

    await sort.click();
    await expect(names(page)).toHaveText(['Diabetic markers', 'Smokers over 40', 'Obese adults']);

    await sort.click();
    await expect(names(page)).toHaveText(['Obese adults', 'Smokers over 40', 'Diabetic markers']);
  });
});
test.describe('Manage Datasets access warning', () => {
  test('A row whose export re-ran for a consent change warns that access changed', async ({
    page,
  }) => {
    // Given
    const [changed, unchanged] = [
      {
        ...mockData[0],
        queries: [
          { queryId: 'q-full', sample: false, resultType: 'DATAFRAME' },
          {
            queryId: 'q-sample',
            sample: true,
            resultType: 'DATAFRAME',
            lastRunTrigger: 'CONSENT_CHANGE',
            lastRunAt: Date.UTC(2026, 11, 1, 12),
            previousRunAt: Date.UTC(2026, 0, 15, 12),
          },
        ],
      },
      {
        ...mockData[0],
        uuid: 'aaaaaaaa-0000-0000-0000-000000000009',
        name: 'unchanged dataset',
        queries: [
          {
            queryId: 'q-other',
            sample: false,
            resultType: 'DATAFRAME',
            lastRunTrigger: 'RESUBMIT',
          },
        ],
      },
    ];
    await mockApiSuccess(page, datasetPath, [changed, unchanged]);

    // When
    await page.goto('/dataset');
    await userIsLoggedIn(page);

    // Then
    await expect(page.getByTestId(`dataset-access-changed-${changed.uuid}`)).toHaveText(
      'Your access changed since the last export',
    );
    await expect(page.getByTestId(`dataset-access-changed-${unchanged.uuid}`)).toHaveCount(0);
  });
});
test.describe('dataset in a fresh tab', () => {
  // A token but no user in sessionStorage, as in a newly opened tab. Starting signed out keeps
  // the fixture from seeding the user, whatever order the init scripts run in.
  test.use({ storageState: 'tests/end-to-end/.auth/unauthenticated.json' });

  test('Opens without bouncing the user away', async ({ page }) => {
    // Given
    await page.addInitScript((token) => localStorage.setItem('token', token), mockToken);
    await mockApiSuccess(page, '*/**/psama/user/me', { ...picsureUser, ...userTypes.generalUser });
    await mockApiSuccess(page, '*/**/psama/user/me/consents', { consents: picsureUser.consents });
    await mockApiSuccess(page, datasetPath, mockData);

    // When
    await page.goto('/dataset');

    // Then
    await expect(page.getByTestId('dataset-active-table')).toBeVisible();
    await expect(page).toHaveURL('/dataset');
  });
});

const busyPaths = {
  consents: '\\_consents\\',
  topmed: '\\_topmed_consents\\',
  bmi: '\\phs000001\\examination\\body measures\\Body Mass Index (kg per m**2)\\',
  waist: '\\phs000001\\examination\\body measures\\Waist Circumference (cm)\\',
  age: '\\phs000001\\demographics\\AGE\\',
  race: '\\phs000001\\demographics\\Race/Hispanic origin\\',
  gender: '\\phs000001\\demographics\\Gender\\',
  diabetes: '\\phs000001\\laboratory and questionnaire\\Doctor told you have diabetes\\',
  glucose: '\\phs000001\\laboratory and questionnaire\\Fasting Glucose (mg/dL)\\',
  smoker: '\\phs000003\\questionnaire\\smoking\\Smoked at least 100 cigarettes in life\\',
};

/** A V3 dataset with a range, a value list, an OR group, a genomic filter and an unexported filter. */
const busyDataset = {
  ...mockData[0],
  query: {
    ...mockData[0].query,
    query: JSON.stringify({
      query: {
        select: [
          busyPaths.consents,
          busyPaths.topmed,
          busyPaths.bmi,
          busyPaths.waist,
          busyPaths.age,
          busyPaths.race,
          busyPaths.gender,
        ],
        authorizationFilters: [],
        phenotypicClause: {
          operator: 'AND',
          not: false,
          phenotypicClauses: [
            { phenotypicFilterType: 'FILTER', conceptPath: busyPaths.bmi, min: 30, not: false },
            {
              phenotypicFilterType: 'FILTER',
              conceptPath: busyPaths.age,
              min: 40,
              max: 65,
              not: false,
            },
            {
              phenotypicFilterType: 'FILTER',
              conceptPath: busyPaths.race,
              values: ['Mexican American', 'Other Hispanic', 'Non-Hispanic White'],
              not: false,
            },
            {
              operator: 'OR',
              not: false,
              phenotypicClauses: [
                {
                  phenotypicFilterType: 'FILTER',
                  conceptPath: busyPaths.diabetes,
                  values: ['Yes'],
                  not: false,
                },
                {
                  phenotypicFilterType: 'FILTER',
                  conceptPath: busyPaths.glucose,
                  min: 126,
                  not: false,
                },
              ],
            },
            { phenotypicFilterType: 'REQUIRED', conceptPath: busyPaths.smoker, not: false },
          ],
        },
        genomicFilters: [
          { key: 'Gene_with_variant', values: ['BRCA1'] },
          { key: 'Variant_consequence_calculated', values: ['missense_variant'] },
          { key: 'Variant_frequency_as_text', values: ['Rare'] },
        ],
        expectedResultType: 'DATAFRAME',
        picsureId: null,
        id: null,
      },
      resourceUUID: mockData[0].query.resource.uuid,
    }),
  },
};

/** Answers every concept detail request with a concept named after its path's last part, except AGE. */
function mockAnyConceptDetail(page: Page) {
  return page.route(`${conceptsDetailPath}/**`, (route: Route) => {
    const conceptPath = route.request().postData() ?? '';
    const parts = conceptPath.split('\\').filter(Boolean);
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        conceptPath,
        dataset: parts[0],
        name: parts.at(-1),
        display: conceptPath === busyPaths.age ? 'Age at screening' : parts.at(-1),
        type: 'Categorical',
        values: [],
        description: null,
        allowFiltering: true,
        studyAcronym: 'NHANES',
        children: null,
        meta: {},
        table: null,
        study: null,
      }),
    });
  });
}

test.describe('dataset/[uuid]', () => {
  test('Dataset values present on page', async ({ page }) => {
    // Given
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');

    // Then
    await expect(page.getByTestId('dataset-summary-container')).toBeVisible();
    await expect(page.getByTestId('dataset-summary-name')).toBeVisible();
    await expect(page.getByTestId('dataset-summary-uuid')).toBeVisible();
    await expect(page.getByTestId('dataset-tree-container')).toBeVisible();
  });
  test('Export and Restore Filters sit beside the Dataset ID Summary heading', async ({ page }) => {
    // Given
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);

    // When
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);

    // Then
    const summary = page.getByTestId('dataset-summary-container');
    const heading = summary.getByRole('heading', { name: 'Dataset ID Summary' });
    const exportLink = summary.getByRole('link', { name: 'Export' });
    const restore = summary.getByTestId('dataset-restore-filters-trigger');
    await expect(exportLink).toHaveAttribute(
      'href',
      `/explorer/export?dataset=${mockData[0].uuid}`,
    );
    await expect(restore).toBeEnabled();
    const [headingBox, exportBox, restoreBox] = await Promise.all(
      [heading, exportLink, restore].map((element) => element.boundingBox()),
    );
    expect(exportBox!.x).toBeGreaterThan(headingBox!.x + headingBox!.width);
    expect(restoreBox!.x).toBeGreaterThan(exportBox!.x);
    expect(Math.abs(exportBox!.y - restoreBox!.y)).toBeLessThan(2);
    await expect(
      page.getByTestId('dataset-tree-container').getByText('Restore Filters'),
    ).toHaveCount(0);
  });
  test('Error message on api error', async ({ page }) => {
    // Given
    await mockApiFail(page, `${datasetPath}/${mockData[0].uuid}`, 'accessdenied');
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);

    // Then
    await expect(page.getByTestId('ui-error-alert')).toBeVisible();
  });
  test('Back button is visible and navigates to /dataset', async ({ page }) => {
    // Given
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await mockApiSuccess(page, datasetPath, mockData);
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');

    // When
    await page.getByTestId('ui-page-back').click();

    // Then
    await expect(page).toHaveURL(new RegExp('/dataset$'));
  });
  test('Dataset name displays correct value', async ({ page }) => {
    // Given
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');

    // Then
    await expect(page.getByTestId('dataset-summary-name')).toHaveText(mockData[0].name);
  });
  test('Dataset queryId displays correct value', async ({ page }) => {
    // Given
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');

    // Then
    await expect(page.getByTestId('dataset-summary-uuid')).toContainText(mockData[0].query.uuid);
  });
  test('Filter chips are visible even on detail request failure', async ({ page }) => {
    // Given
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await mockApiFail(page, '*/**/picsure/dictionary/concepts/detail/**', 'failed');
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');

    // Then
    await expect(page.getByTestId('dataset-filter-chip').first()).toBeVisible();
  });
  test('Restore Filters says why it is unavailable when the filters fail to load', async ({
    page,
  }) => {
    // Given
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await mockApiFail(page, `${conceptsDetailPath}/**`, 'failed');
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);

    // When
    const restore = page.getByTestId('dataset-restore-popover-trigger');
    await expect(restore).toHaveAttribute('aria-disabled', 'true');
    await restore.focus();

    // Then
    await expect(page.getByTestId('dataset-restore-popover')).toContainText(
      "This query can't currently be restored because it has returned errors.",
    );
    await expect(page.getByTestId('dataset-restore-filters-trigger')).toHaveCount(0);
  });
  test('Cohort and Variables section is visible', async ({ page }) => {
    // Given
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');

    // Then
    await expect(page.getByTestId('dataset-tree-container')).toBeVisible();
  });
  test('Busy dataset shows its filters in the tree without sideways scroll at 400px', async ({
    page,
  }) => {
    // Given
    await page.setViewportSize({ width: 400, height: 900 });
    await mockAnyConceptDetail(page);
    await mockApiSuccess(page, `${datasetPath}/${busyDataset.uuid}`, busyDataset);

    // When
    await page.goto(`/dataset/${busyDataset.uuid}`);
    await userIsLoggedIn(page);
    const tree = page.getByTestId('dataset-tree-container');

    // Then
    await expect(tree.getByRole('group', { name: 'Any of' })).toBeVisible();
    await expect(tree.getByTestId('dataset-filter-chip')).toHaveCount(7);
    await expect(
      tree.getByTitle('Age at screening from NHANES · phs000001, filter: 40 to 65'),
    ).toBeVisible();
    await expect(tree.getByTitle('BRCA1, filter: missense_variant, Rare')).toBeVisible();
    await expect(page.getByTestId('ui-error-alert')).toHaveCount(0);
    await expect(page.getByTestId('dataset-export')).toBeVisible();
    const overflow = await page.evaluate(() =>
      ['#app-page', '[data-testid="dataset-tree-container"]'].map((selector) => {
        const element = document.querySelector(selector);
        return element ? element.scrollWidth - element.clientWidth : NaN;
      }),
    );
    expect(overflow).toEqual([0, 0]);
  });
  test('Shows error when dataset query version is unknown', async ({ page }) => {
    // Given — query with no phenotypicClause or categoryFilters maps to version UNKNOWN (query = null)
    const unknownVersionDataset = {
      ...mockData[0],
      query: {
        ...mockData[0].query,
        query: JSON.stringify({
          '@type': 'GeneralQueryRequest',
          resourceCredentials: { BEARER_TOKEN: null },
          query: { select: [], expectedResultType: 'DATAFRAME' },
          resourceUUID: mockData[0].query.resource.uuid,
        }),
      },
    };
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, unknownVersionDataset);
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);

    // Then
    await expect(page.getByTestId('dataset-summary-container')).toBeVisible();
    await expect(page.getByTestId('dataset-summary-uuid')).toContainText(mockData[0].query.uuid);
    await expect(page.getByTestId('ui-error-alert')).toBeVisible();
    await expect(page.getByTestId('dataset-export')).toHaveCount(0);
  });
  test('Saved V2 filters are visible but cannot be restored when compatibility is disabled', async ({
    page,
  }) => {
    // Given
    const savedV2Dataset = {
      ...mockData[0],
      query: {
        ...mockData[0].query,
        query: JSON.stringify({
          query: {
            categoryFilters: { [datasetDetails.paths.GENDER]: ['Undisclosed'] },
            numericFilters: {},
            requiredFields: [],
            anyRecordOf: [],
            anyRecordOfMulti: [],
            fields: [datasetDetails.paths.HEIGHT],
            crossCountFields: [],
            variantInfoFilters: [],
            expectedResultType: 'DATAFRAME',
          },
          resourceUUID: mockData[0].query.resource.uuid,
        }),
      },
    };
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, savedV2Dataset);

    // When
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);

    // Then
    await expect(page.getByTestId('dataset-tree-container')).toBeVisible();
    await expect(page.getByTestId('dataset-restore-filters-trigger')).not.toBeVisible();
    await expect(page.getByTestId('dataset-restore-popover-trigger')).toBeDisabled();
    await expect(page.getByTestId('dataset-export')).toHaveCount(0);
  });

  test('Saved V2 filters can be restored when compatibility is enabled', async ({ page }) => {
    // Given
    await mockApiConfig(page, {
      features: [{ name: 'RESTORE_V2_QUERY', value: 'true' }],
    });
    const savedV2Dataset = {
      ...mockData[0],
      query: {
        ...mockData[0].query,
        query: JSON.stringify({
          query: {
            categoryFilters: { [datasetDetails.paths.GENDER]: ['Undisclosed'] },
            numericFilters: {},
            requiredFields: [],
            anyRecordOf: [],
            anyRecordOfMulti: [],
            fields: [datasetDetails.paths.HEIGHT],
            crossCountFields: [],
            variantInfoFilters: [],
            expectedResultType: 'DATAFRAME',
          },
          resourceUUID: mockData[0].query.resource.uuid,
        }),
      },
    };
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, savedV2Dataset);
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);

    // When
    await page.getByTestId('dataset-restore-filters-trigger').click();
    await page
      .getByTestId('dataset-restore-filters')
      .getByRole('button', { name: 'Restore Filters' })
      .click();
    await page.waitForURL('**/explorer');

    // Then
    await expect(
      page.getByTestId(`results-filter-item-${datasetDetails.paths.GENDER}`),
    ).toBeVisible();
    await expect(
      page.getByTestId(`results-export-item-${datasetDetails.paths.HEIGHT}`),
    ).toBeVisible();
  });

  test('Restore Filters confirms, shows success toast, and navigates to explorer', async ({
    page,
  }) => {
    // Given
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');

    // When - open modal and confirm
    await page.getByTestId('dataset-restore-filters-trigger').click();
    await page
      .getByTestId('dataset-restore-filters')
      .getByRole('button', { name: 'Restore Filters' })
      .click();

    // Then
    await expect(page.getByTestId('toast-root')).toBeVisible();
    await expect(page.getByTestId('toast-root')).toHaveAttribute('data-type', 'success');
    await expect(page).toHaveURL(new RegExp('/explorer'));
  });
  test.describe('restoring a filter the user lacks consent for', () => {
    const { GENDER, HEIGHT, SEX } = datasetDetails.paths;
    const datasetUrl = new RegExp(`/dataset/${mockData[0].uuid}$`);
    const activeFilter = {
      uuid: 'active-filter',
      id: SEX,
      filterType: 'Categorical',
      displayType: 'restrict',
      variableName: 'SEX',
      allowFiltering: true,
      dataset: 'phs001',
      categoryValues: ['MALE'],
    };

    async function confirmRestore(page: Page) {
      await page.getByTestId('dataset-restore-filters-trigger').click();
      await page
        .getByTestId('dataset-restore-filters')
        .getByRole('button', { name: 'Restore Filters' })
        .click();
    }

    test.beforeEach(async ({ page }) => {
      // The saved query's filter now belongs to a study the user has no consent for
      await mockDictionaryAPI(page, `${conceptsDetailPath}/*`, {
        ...datasetDetails.concepts,
        [GENDER]: { ...datasetDetails.concepts[GENDER], dataset: 'denied-study' },
      });
      await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
      await page.addInitScript((filter) => {
        sessionStorage.setItem(
          'filterTree',
          JSON.stringify({ uuid: 'root', operator: 'AND', children: [filter] }),
        );
      }, activeFilter);
    });

    test('asks first, and cancelling keeps the active query', async ({ page }) => {
      await page.goto(`/dataset/${mockData[0].uuid}`);
      await userIsLoggedIn(page);

      await confirmRestore(page);

      const prompt = page.getByTestId('dataset-restore-unconsented');
      await expect(prompt).toContainText('You are not authorized to access the data');
      await expect(prompt.getByRole('listitem')).toHaveCount(1);
      await prompt.getByRole('button', { name: 'Cancel' }).click();

      await expect(prompt).toBeHidden();
      await expect(page).toHaveURL(datasetUrl);
      await expect(page.getByTestId('toast-root')).toHaveCount(0);
      const stored = await page.evaluate(() => sessionStorage.getItem('filterTree'));
      expect(JSON.parse(stored!).children).toEqual([expect.objectContaining(activeFilter)]);
    });

    test('restores the rest when the user goes on without it', async ({ page }) => {
      await page.goto(`/dataset/${mockData[0].uuid}`);
      await userIsLoggedIn(page);

      await confirmRestore(page);
      await page
        .getByTestId('dataset-restore-unconsented')
        .getByRole('button', { name: 'Restore Without Them' })
        .click();

      await expect(page).toHaveURL(/\/explorer$/);
      await expect(page.getByTestId('toast-root')).toHaveAttribute('data-type', 'success');
      await expect(page.getByTestId(`results-export-item-${HEIGHT}`)).toBeVisible();
      await expect(page.getByTestId(`results-filter-item-${GENDER}`)).toHaveCount(0);
      await expect(page.getByTestId(`results-filter-item-${SEX}`)).toHaveCount(0);
      await expect(page.getByTestId('explorer-filter-warning')).toBeHidden();
    });

    test('waits for consents that are still loading', async ({ page }) => {
      await reloadStateWithoutAccess(page);
      let sendConsents!: () => void;
      const consentsHeld = new Promise<void>((resolve) => (sendConsents = resolve));
      await page.route('*/**/psama/user/me/consents', async (route) => {
        await consentsHeld;
        await route.fulfill({ json: { consents: mockConsents } });
      });
      await page.goto(`/dataset/${mockData[0].uuid}`);
      await userIsLoggedIn(page);

      await confirmRestore(page);
      await expect(page.getByTestId('dataset-restore-filters-trigger')).toBeDisabled();
      await expect(page).toHaveURL(datasetUrl);

      sendConsents();

      await expect(page.getByTestId('dataset-restore-unconsented')).toBeVisible();
      await expect(page).toHaveURL(datasetUrl);
    });
  });
  test('Restore Filters adds filters to Result Panel', async ({ page }) => {
    // Given
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);

    // When - open modal and confirm
    await page.getByTestId('dataset-restore-filters-trigger').click();
    await page
      .getByTestId('dataset-restore-filters')
      .getByRole('button', { name: 'Restore Filters' })
      .click();
    await page.waitForURL('**/explorer');
    await expect(page.locator('#results-panel')).toBeVisible();

    // Then
    await expect(
      page.getByTestId(`results-filter-item-${datasetDetails.paths.GENDER}`),
    ).toBeVisible();
    await expect(
      page.getByTestId(`results-export-item-${datasetDetails.paths.GENDER}`),
    ).toBeVisible();
    await expect(
      page.getByTestId(`results-export-item-${datasetDetails.paths.HEIGHT}`),
    ).toBeVisible();
    await expect(
      page.getByTestId(`results-export-item-${datasetDetails.paths.WEIGHT}`),
    ).toBeVisible();
  });
  test('Restore Filters modal shows warning when existing filters are present', async ({
    page,
  }) => {
    // Given - restore filters once to populate the filter store
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');
    await page.getByTestId('dataset-restore-filters-trigger').click();
    await page
      .getByTestId('dataset-restore-filters')
      .getByRole('button', { name: 'Restore Filters' })
      .click();
    await expect(page).toHaveURL(new RegExp('/explorer'));
    await page.waitForURL('**/explorer');

    // When - navigate back to dataset and open the restore modal again
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');
    await page.getByTestId('dataset-restore-filters-trigger').click();

    // Then - warning is shown in the modal
    await expect(page.getByTestId('dataset-restore-filters')).toBeVisible();
    await expect(page.getByTestId('ui-error-alert')).toBeVisible();
    await expect(page.getByTestId('ui-error-alert')).toContainText(
      'You already have active filters.',
    );
  });
  test('Restore Filters with existing filters still redirects to explorer with success toast', async ({
    page,
  }) => {
    // Given - restore filters once to populate the filter store
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');
    await page.getByTestId('dataset-restore-filters-trigger').click();
    await page
      .getByTestId('dataset-restore-filters')
      .getByRole('button', { name: 'Restore Filters' })
      .click();
    await expect(page).toHaveURL(new RegExp('/explorer'));

    // When - navigate back, open modal, and confirm despite warning
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');
    await page.getByTestId('dataset-restore-filters-trigger').click();
    await page
      .getByTestId('dataset-restore-filters')
      .getByRole('button', { name: 'Restore Filters' })
      .click();
    await expect(page).toHaveURL(new RegExp('/explorer'));
    await page.waitForURL('**/explorer');

    // Then - still gets success toast and redirected
    await expect(page.getByTestId('toast-root')).toBeVisible();
    await expect(page.getByTestId('toast-root')).toHaveAttribute('data-type', 'success');
    await expect(page).toHaveURL(new RegExp('/explorer'));
  });
  test('Restore Filters for AnyRecordOf uses tree children as concept paths', async ({ page }) => {
    // Given — archived dataset has an ANY_RECORD_OF filter on \\phs001\\
    const anyRecordOfDataset = mockData[1];
    const anyRecordOfConceptPath = '\\phs001\\';
    const treeResponse = {
      conceptPath: anyRecordOfConceptPath,
      name: 'phs001',
      display: 'Study phs001',
      dataset: 'phs001',
      allowFiltering: false,
      type: 'AnyRecordOf',
      children: [
        {
          conceptPath: '\\phs001\\demographics\\',
          name: 'demographics',
          display: 'Demographics',
          dataset: 'phs001',
          allowFiltering: true,
          type: 'Categorical',
          children: [],
        },
        {
          conceptPath: '\\phs001\\vitals\\',
          name: 'vitals',
          display: 'Vitals',
          dataset: 'phs001',
          allowFiltering: true,
          type: 'Continuous',
          children: [],
        },
      ],
    };
    await mockApiSuccess(page, `${datasetPath}/${anyRecordOfDataset.uuid}`, anyRecordOfDataset);
    await mockApiSuccess(page, `${conceptTreePath}/**`, treeResponse);

    // When — restore filters
    await page.goto(`/dataset/${anyRecordOfDataset.uuid}`);
    await userIsLoggedIn(page);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');
    await page.getByTestId('dataset-restore-filters-trigger').click();
    await page
      .getByTestId('dataset-restore-filters')
      .getByRole('button', { name: 'Restore Filters' })
      .click();
    await page.waitForURL('**/explorer');
    await expect(page.locator('#results-panel')).toBeVisible();

    // Then — the AnyRecordOf filter appears in the result panel
    await expect(page.getByTestId(`results-filter-item-${anyRecordOfConceptPath}`)).toBeVisible();
  });

  test('Copy button on queryId shows popup', async ({ page }) => {
    // Given
    await mockApiSuccess(page, `${datasetPath}/${mockData[0].uuid}`, mockData[0]);
    await page.goto(`/dataset/${mockData[0].uuid}`);
    await userIsLoggedIn(page);
    await page.waitForSelector('[data-testid="dataset-summary-container"]');

    // When
    const copyBtn = page.getByTestId(`dataset-query-copy-${mockData[0].query.uuid}-trigger`);
    await copyBtn.click();

    // Then
    await expect(page.getByTestId(`dataset-query-copy-${mockData[0].query.uuid}`)).toBeVisible();
  });
});
