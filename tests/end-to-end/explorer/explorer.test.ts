import { expect, type Route } from '@playwright/test';
import {
  test,
  mockApiFail,
  mockApiConfig,
  mockApiSuccess,
  mockConceptLookups,
} from '../custom-context';
import { searchPage } from '../../support/data/catalog';
import {
  details,
  facetsResponse,
  facetsWithZeroCounts,
  hierarchyResponse,
  searchResults as mockData,
} from '../../support/data/explore';
import {
  conceptHierarchyPath,
  conceptTreePath,
  facetResultPath,
  searchResultPath,
} from '../../support/paths';
import { Internal } from '../../../src/lib/api/paths';
import {
  expectUniqueIds,
  getOption,
  clickNthFilterIcon,
  optionsHaveLoaded,
  userIsLoggedIn,
  userIsLoggedOut,
} from '../utils';

test.describe('Explorer for authenticated users', () => {
  test.beforeEach(async ({ page }) => {
    await mockApiConfig(page, {
      features: [
        { name: 'ALLOW_EXPORT_ENABLED', value: 'true' },
        { name: 'ENABLE_HIERARCHY', value: 'true' },
      ],
    });
    await mockConceptLookups(page);
    await page.route(searchResultPath, async (route: Route) => route.fulfill({ json: mockData }));
    await page.route(facetResultPath, async (route: Route) =>
      route.fulfill({ json: facetsResponse }),
    );
  });

  test.use({ storageState: 'tests/end-to-end/.auth/generalUser.json' });

  test('Has filters, and searchbar when a search is from the landing page', async ({ page }) => {
    // Given
    await page.goto('/');
    await page.getByTestId('ui-search-input').fill('somedata');
    await page.locator('#explorer-search-submit').click();

    // Then
    await expect(page.locator('#explorer-search-bar')).toBeVisible();
    await expect(page.locator('#explorer-facet-sidebar')).toBeVisible();
  });
  test('Has filters, and searchbar when a search is from the url', async ({ page }) => {
    // Given
    await page.goto('/explorer?search=somedata');
    await userIsLoggedIn(page);

    // Then
    await expect(page.locator('#explorer-search-bar')).toBeVisible();
    await expect(page.locator('#explorer-facet-sidebar')).toBeVisible();
  });
  test('Facets with zero count are hidden', async ({ page }) => {
    const facetWithNoMatches = facetsWithZeroCounts[0].facets.find(({ count }) => count === 0)!;
    await page.route(facetResultPath, async (route: Route) =>
      route.fulfill({ json: facetsWithZeroCounts }),
    );
    // Given
    await page.goto('/explorer?search=somedata');
    await userIsLoggedIn(page);

    // Then
    await expect(page.locator('#explorer-facet-sidebar')).toBeVisible();
    await expect(
      page
        .getByTestId('accordion-item')
        .first()
        .getByTestId(`explorer-facet-label-${facetWithNoMatches.name}`),
    ).not.toBeVisible();
  });
  test('Says so when a search matches nothing', async ({ page }) => {
    // Given
    await mockApiSuccess(page, searchResultPath, searchPage([]));
    await page.goto('/explorer?search=somedata');
    await userIsLoggedIn(page);

    // Then
    await expect(page.locator('tbody')).toHaveText('No entries found.');
    await expect(page.getByTestId('ui-error-alert')).toHaveCount(0);
  });
  test('Can search with empty search bar', async ({ page }) => {
    // Given
    await page.goto('/explorer');
    await userIsLoggedIn(page);

    // Then
    await expect(page.locator('#explorer-search-bar')).toBeVisible();
    await expect(page.locator('#explorer-search-submit')).not.toBeDisabled();
  });
  test('Has search result table when search is executed', async ({ page }) => {
    // Given
    await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
      route.fulfill({ body: '9999' }),
    );
    await page.goto('/explorer');
    await userIsLoggedIn(page);

    // When
    await page.getByTestId('ui-search-input').fill('somedata');
    await page.locator('#explorer-search-submit').click();

    // Then
    await expect(page.locator('table')).toBeVisible();
  });
  test('Row actions stay on one line', async ({ page }) => {
    // Given
    await page.goto('/explorer?search=somedata');
    await userIsLoggedIn(page);

    // Then
    const actions = page.locator('#explorer-table-row-0 td').last().locator('button');
    await expect(actions).toHaveCount(4);
    const tops = await actions.evaluateAll((buttons) =>
      buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
    );
    expect(new Set(tops).size).toBe(1);
  });
  test('Searching again for the current term still logs page.navigate', async ({ page }) => {
    // Given
    await page.goto('/explorer?search=somedata');
    await userIsLoggedIn(page);
    await expect(page.locator('table')).toBeVisible();
    const navigations: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'POST' || !request.url().includes(Internal.Log)) return;
      const { action, metadata } = JSON.parse(request.postData() || '{}');
      if (action === 'page.navigate') navigations.push(metadata);
    });

    // When
    await page.locator('#explorer-search-submit').click();

    // Then
    await expect
      .poll(() => navigations)
      .toEqual([{ from: '/explorer', to: '/explorer', type: 'goto' }]);
  });
  test('Scrolls to the top of the search results only when changing pages', async ({ page }) => {
    const pageOneResults = {
      ...mockData,
      totalPages: 2,
      totalElements: 200,
      numberOfElements: 100,
      number: 0,
      first: true,
      last: false,
      size: 100,
      pageable: {
        ...mockData.pageable,
        pageSize: 100,
      },
      content: Array.from({ length: 100 }, (_, index) => ({
        ...mockData.content[index % mockData.content.length],
        conceptPath: `\\test\\page-one-result-${index}\\`,
        name: `page-one-result-${index}`,
      })),
    };
    const pageTwoResults = {
      ...pageOneResults,
      number: 1,
      first: false,
      last: true,
      pageable: {
        ...pageOneResults.pageable,
        pageNumber: 1,
        offset: 100,
      },
      content: Array.from({ length: 100 }, (_, index) => ({
        ...mockData.content[index % mockData.content.length],
        conceptPath: `\\test\\page-two-result-${index}\\`,
        name: `page-two-result-${index}`,
      })),
    };
    await page.route(
      searchResultPath.replace('page_size=10', 'page_size=100'),
      async (route: Route) => route.fulfill({ json: pageOneResults }),
    );
    await page.route(
      searchResultPath.replace('page_number=0&page_size=10', 'page_number=1&page_size=100'),
      async (route: Route) => route.fulfill({ json: pageTwoResults }),
    );
    await page.goto('/explorer?search=sex');
    await userIsLoggedIn(page);

    await page.getByLabel('Rows per page').selectOption('100');
    await expect(page.locator('#explorer-table tbody tr[id^="explorer-table-row-"]')).toHaveCount(
      100,
    );
    const scrollContainer = page.locator('#app-page');
    await scrollContainer.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    expect(await scrollContainer.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

    await page.getByLabel('Next', { exact: true }).click();
    await expect(page.getByLabel('Page 2')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByText('page-two-result-0', { exact: true })).toBeVisible();
    await expect
      .poll(() =>
        page.locator('#explorer-table').evaluate((table) => {
          const container = document.querySelector('#app-page');
          return Math.abs(
            table.getBoundingClientRect().top - (container?.getBoundingClientRect().top ?? 0),
          );
        }),
      )
      .toBeLessThan(2);

    const currentPageButton = page.getByLabel('Page 2');
    await currentPageButton.scrollIntoViewIfNeeded();
    const currentPageScroll = await currentPageButton.evaluate((button) => {
      const container = document.querySelector('#app-page');
      if (!container) throw new Error('Page scroll container not found');

      const before = container.scrollTop;
      (button as HTMLButtonElement).click();
      return { before, after: container.scrollTop };
    });
    expect(currentPageScroll.before).toBeGreaterThan(0);
    expect(currentPageScroll.after).toBe(currentPageScroll.before);
  });
  test('Logs row clicks and page changes from the results table', async ({ page }) => {
    // Given
    const pageResults = (pageNumber: number, pageSize = 10) => ({
      ...mockData,
      totalPages: Math.ceil(20 / pageSize),
      totalElements: 20,
      numberOfElements: pageSize,
      number: pageNumber,
      first: pageNumber === 0,
      last: (pageNumber + 1) * pageSize >= 20,
      pageable: { ...mockData.pageable, pageNumber, pageSize, offset: pageNumber * pageSize },
      content: Array.from({ length: pageSize }, (_, index) => ({
        ...mockData.content[index % mockData.content.length],
        conceptPath: `\\test\\page-${pageNumber}-result-${index}\\`,
        name: `page-${pageNumber}-result-${index}`,
      })),
    });
    await page.route(searchResultPath, async (route: Route) =>
      route.fulfill({ json: pageResults(0) }),
    );
    await page.route(
      searchResultPath.replace('page_number=0', 'page_number=1'),
      async (route: Route) => route.fulfill({ json: pageResults(1) }),
    );
    await page.route(
      searchResultPath.replace('page_size=10', 'page_size=20'),
      async (route: Route) => route.fulfill({ json: pageResults(0, 20) }),
    );
    await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
      route.fulfill({ body: '9999' }),
    );
    const logs: { action?: string; metadata?: Record<string, unknown> }[] = [];
    await page.route('**/api/v1/log', (route) => {
      const { action, metadata } = route.request().postDataJSON() ?? {};
      if (action?.startsWith('search_result.')) logs.push({ action, metadata });
      return route.fulfill({ status: 202, json: { result: 'accepted' } });
    });
    await page.goto('/explorer?search=somedata');
    await userIsLoggedIn(page);
    const firstRow = page.locator('#explorer-table-row-0');
    await expect(firstRow).toContainText('page-0-result-0');

    // When
    await firstRow.click();
    await page.getByLabel('Next', { exact: true }).click();
    await expect(firstRow).toContainText('page-1-result-0');
    await firstRow.focus();
    await page.keyboard.press('ArrowUp');
    await expect(firstRow).toContainText('page-0-result-0');
    await page.getByLabel('Rows per page').selectOption('20');

    // Then
    await expect
      .poll(() => logs)
      .toEqual([
        {
          action: 'search_result.row_click',
          metadata: {
            variable: '\\test\\page-0-result-0\\',
            open: true,
            pageContext: expect.anything(),
          },
        },
        { action: 'search_result.page_change', metadata: { pageNumber: 2 } },
        { action: 'search_result.page_change', metadata: { pageNumber: 1 } },
        { action: 'search_result.page_size_change', metadata: { pageSize: 20 } },
      ]);
  });
  test('Error message on api error', async ({ page }) => {
    // Given
    await mockApiFail(page, searchResultPath, 'accessdenied');
    await page.goto('/explorer?search=somedata');
    await userIsLoggedIn(page);

    // Then
    await expect(page.getByTestId('ui-error-alert')).toBeVisible();
  });
  test.describe('Search row actions', () => {
    // TODO: Some feartures will be hidden in the future. Cannot use nth.
    test.beforeEach(({ page }) => mockConceptLookups(page));
    test.describe('Keyboard navigation', () => {
      test('Enter expands the info panel and Escape closes it', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        await expect(firstRow).toBeVisible();
        await firstRow.focus();
        await page.keyboard.press('Enter');

        // Then
        const infoPanel = tableBody
          .locator('tr.expandable-row')
          .first()
          .getByTestId('explorer-variable-info');
        await expect(infoPanel).toBeVisible();

        // When
        await page.keyboard.press('Escape');

        // Then
        await expect(infoPanel).not.toBeVisible();
        await expect(firstRow).toBeFocused();
      });
      test('Arrow keys move row focus and "f" opens the filter panel', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        await expect(firstRow).toBeVisible();
        await firstRow.focus();
        await page.keyboard.press('ArrowDown');

        // Then
        await expect(tableBody.locator('#explorer-table-row-1')).toBeFocused();

        // When
        await page.keyboard.press('ArrowUp');
        await expect(tableBody.locator('#explorer-table-row-0')).toBeFocused();
        await page.keyboard.press('f');

        // Then
        await expect(tableBody.locator('tr.expandable-row').first()).toBeVisible();
        await expect(page.getByTestId('filter-categorical')).toBeVisible();
      });
      test('Home and End jump rows, and ArrowRight/ArrowLeft walk the row actions', async ({
        page,
      }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);
        const tableBody = page.locator('#explorer-table tbody');
        const dataRows = tableBody.locator('tr[id^="explorer-table-row-"]');
        await expect(dataRows).toHaveCount(mockData.content.length);
        const firstRow = tableBody.locator('#explorer-table-row-0');
        const lastRow = tableBody.locator(`#explorer-table-row-${mockData.content.length - 1}`);
        const info = firstRow.getByRole('button', { name: 'Information (i)' });
        const filter = firstRow.getByRole('button', { name: 'Filter (f)' });

        // Then: one tab stop per grid; row actions are reached with the arrow keys
        await expect(firstRow).toHaveAttribute('tabindex', '0');
        await expect(lastRow).toHaveAttribute('tabindex', '-1');
        await expect(info).toHaveAttribute('tabindex', '-1');

        // When
        await firstRow.focus();
        await page.keyboard.press('End');

        // Then
        await expect(lastRow).toBeFocused();
        await expect(lastRow).toHaveAttribute('tabindex', '0');

        // When
        await page.keyboard.press('Home');
        await expect(firstRow).toBeFocused();
        await page.keyboard.press('ArrowRight');

        // Then
        await expect(info).toBeFocused();
        await page.keyboard.press('ArrowRight');
        await expect(filter).toBeFocused();
        await page.keyboard.press('ArrowLeft');
        await expect(info).toBeFocused();
        await page.keyboard.press('ArrowLeft');
        await expect(firstRow).toBeFocused();
      });
      test('ArrowDown and ArrowUp at a page edge change pages and focus the first row', async ({
        page,
      }) => {
        // Given
        const pageResults = (pageNumber: number) => ({
          ...mockData,
          totalPages: 2,
          totalElements: 20,
          numberOfElements: 10,
          number: pageNumber,
          first: pageNumber === 0,
          last: pageNumber === 1,
          pageable: { ...mockData.pageable, pageNumber, offset: pageNumber * 10 },
          content: Array.from({ length: 10 }, (_, index) => ({
            ...mockData.content[index % mockData.content.length],
            conceptPath: `\\test\\page-${pageNumber}-result-${index}\\`,
            name: `page-${pageNumber}-result-${index}`,
          })),
        });
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.route(searchResultPath, async (route: Route) =>
          route.fulfill({ json: pageResults(0) }),
        );
        await page.route(
          searchResultPath.replace('page_number=0', 'page_number=1'),
          async (route: Route) => route.fulfill({ json: pageResults(1) }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);
        const tableBody = page.locator('#explorer-table tbody');
        const firstRow = tableBody.locator('#explorer-table-row-0');
        await expect(tableBody.locator('tr[id^="explorer-table-row-"]')).toHaveCount(10);

        // When
        await firstRow.focus();
        await page.keyboard.press('End');
        await expect(tableBody.locator('#explorer-table-row-9')).toBeFocused();
        await page.keyboard.press('ArrowDown');

        // Then
        await expect(page.getByLabel('Page 2')).toHaveAttribute('aria-current', 'page');
        await expect(firstRow).toContainText('page-1-result-0');
        await expect(firstRow).toBeFocused();
        await expect(page.getByText('Page 2 of 2')).toBeAttached();

        // When
        await page.keyboard.press('ArrowUp');

        // Then: paging back also lands on the first row
        await expect(page.getByLabel('Page 1')).toHaveAttribute('aria-current', 'page');
        await expect(firstRow).toContainText('page-0-result-0');
        await expect(firstRow).toBeFocused();
      });
      test('Escape from a panel text field returns to the row, and a second Escape closes it', async ({
        page,
      }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);
        const tableBody = page.locator('#explorer-table tbody');
        const firstRow = tableBody.locator('#explorer-table-row-0');
        await expect(firstRow).toBeVisible();
        await firstRow.focus();
        await page.keyboard.press('f');
        const panel = tableBody.locator('tr.expandable-row');
        const search = panel.getByPlaceholder('Search...').first();
        await expect(search).toBeVisible();

        // When
        await search.focus();
        await page.keyboard.press('Escape');

        // Then
        await expect(firstRow).toBeFocused();
        await expect(panel).toBeVisible();

        // When
        await page.keyboard.press('Escape');

        // Then
        await expect(panel).not.toBeVisible();
        await expect(firstRow).toBeFocused();
      });
      test('Escape on another row closes the expanded row and leaves focus there', async ({
        page,
      }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);
        const tableBody = page.locator('#explorer-table tbody');
        const firstRow = tableBody.locator('#explorer-table-row-0');
        await expect(firstRow).toBeVisible();
        await firstRow.focus();
        await page.keyboard.press('Enter');
        const panel = tableBody.locator('tr.expandable-row');
        await expect(panel).toBeVisible();

        // When
        await page.keyboard.press('ArrowDown');
        const secondRow = tableBody.locator('#explorer-table-row-1');
        await expect(secondRow).toBeFocused();
        await page.keyboard.press('Escape');

        // Then
        await expect(panel).not.toBeVisible();
        await expect(secondRow).toBeFocused();
      });
    });
    test.describe('Info Actions', () => {
      test('Clicking a row opens info panel', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await expect(page.locator('tbody')).toBeVisible();
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        await expect(firstRow).toBeVisible();
        await firstRow.click();

        // Then
        const infoPanel = tableBody
          .locator('tr.expandable-row')
          .first()
          .getByTestId('explorer-variable-info');
        await expect(infoPanel).toBeVisible();
      });
      test('Clicking the row again closes the info panel', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        const tableBody = page.locator('tbody');
        await expect(tableBody).toBeVisible();
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        await expect(firstRow).toBeVisible();
        await firstRow.click();

        // Then
        const infoPanel = tableBody
          .locator('tr.expandable-row')
          .first()
          .getByTestId('explorer-variable-info');
        await expect(infoPanel).toBeVisible();

        // Then
        await firstRow.click();
        await expect(infoPanel).not.toBeVisible();
      });
      test('Clicking the info icon opens and then closes the info panel', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await expect(page.locator('tbody')).toBeVisible();
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        const infoIcon = firstRow.locator('td').last().locator('button').first();
        await expect(infoIcon).toBeVisible();
        await infoIcon.click();

        // Then
        const infoPanel = tableBody
          .locator('tr.expandable-row')
          .first()
          .getByTestId('explorer-variable-info');
        await expect(infoPanel).toBeVisible();

        // Then
        await infoIcon.click();
        await expect(infoPanel).not.toBeVisible();
      });
      test('Clicking the info icon opens the info panel with the correct information', async ({
        page,
      }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await expect(page.locator('tbody')).toBeVisible();
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        const infoIcon = firstRow.locator('td').last().locator('button').first();
        await expect(infoIcon).toBeVisible();
        await infoIcon.click();

        // Then
        const infoPanel = tableBody.locator('tr.expandable-row').first();
        await expect(infoPanel).toBeVisible();
        const variableInfo = infoPanel.getByTestId('explorer-variable-info');
        await expect(variableInfo).toBeVisible();
        // Check Variable Information
        await expect(variableInfo.getByText('Variable Information')).toBeVisible();
        await expect(variableInfo).toContainText('Name: ' + details[0].display);
        await expect(variableInfo).toContainText('Accession: ' + details[0].name);
        await expect(variableInfo).toContainText('Type: ' + details[0].type);
        await expect(variableInfo).toContainText('Description: ' + details[0].description);

        // Check Dataset Information
        const datasetInfo = infoPanel.getByTestId('dataset-info');
        await expect(datasetInfo.getByText('Dataset Information')).toBeVisible();
        await expect(datasetInfo).toContainText('Name: ' + details[0].table.display);
        await expect(datasetInfo).toContainText('Accession: ' + details[0].table.name);
        await expect(datasetInfo).toContainText('Description: ' + details[0].table.description);

        // Check Study Information
        const studyInfo = infoPanel.getByTestId('explorer-study-info');
        await expect(studyInfo.getByText('Study Information')).toBeVisible();
        await expect(studyInfo).toContainText('Study Name: ' + details[0].study.fullName);
        await expect(studyInfo).toContainText('Study Accession: ' + details[0].study.ref);
      });
      test('Clicking a filter button opens the filter panel & then clicking another row opens the info panel', async ({
        page,
      }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        const tableBody = page.locator('tbody');
        await clickNthFilterIcon(page);
        const filterPanel = tableBody.getByTestId('filter-component');
        await expect(filterPanel).toBeVisible();
        // Filtered to data rows, so the open expansion row between them - and the
        // spinner row during loading - cannot shift the index.
        const secondDataRow = tableBody.locator('tr[id^="explorer-table-row-"]').nth(1);
        await expect(secondDataRow).toBeVisible();
        await secondDataRow.click();

        // Then
        const infoPanel = tableBody
          .locator('tr.expandable-row')
          .getByTestId('explorer-variable-info');
        await expect(infoPanel).toBeVisible();
        await expect(filterPanel).not.toBeVisible();
      });
    });
    test.describe('Filter Actions', () => {
      test('Clicking the filter button opens and then closes the filter panel', async ({
        page,
      }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await clickNthFilterIcon(page);

        // Then
        const tableBody = page.locator('tbody');
        const panel = tableBody.locator('tr.expandable-row').first();
        await expect(panel).toBeVisible();

        // Then
        await clickNthFilterIcon(page);
        await expect(panel).not.toBeVisible();
      });
      test('Clicking the filter button opens the correct filter panel', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await clickNthFilterIcon(page);

        // Then
        const tableBody = page.locator('tbody');
        const panel = tableBody.locator('tr.expandable-row').first();
        await expect(panel).toBeVisible();
        await expect(page.getByTestId('filter-categorical')).toBeVisible();
      });
      test('Clicking the filter button opens the correct filter panel (numerical)', async ({
        page,
      }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await clickNthFilterIcon(page, 3);

        // Then
        const tableBody = page.locator('tbody');
        const panel = tableBody.locator('tr.expandable-row').first();
        await expect(panel).toBeVisible();
        await expect(page.getByTestId('filter-numerical')).toBeVisible();
      });
      test('Searching in filter shows only searched options', async ({ page }) => {
        // Given
        const row = mockData.content[0];
        const searchValue = 'No';

        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);
        await clickNthFilterIcon(page, 0);
        await optionsHaveLoaded(page);

        // When
        await page
          .getByTestId('ui-options-selection-list')
          .getByPlaceholder('Search...')
          .fill(searchValue);

        // Then
        const searchString = (value: string) =>
          value.toLowerCase().includes(searchValue.toLowerCase());
        const include = (row.values || []).filter(searchString);
        const exclude = (row.values || []).filter((value) => !searchString(value));
        const options = page.getByTestId('ui-options-selection-list-available');
        await Promise.all([
          ...include.map((value) =>
            expect(options.getByLabel(value, { exact: true })).toBeVisible(),
          ),
          ...exclude.map((value) =>
            expect(options.getByLabel(value, { exact: true })).not.toBeVisible(),
          ),
        ]);
        await expectUniqueIds(page);
      });
      test('Select all disabled when all options are added', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);
        await clickNthFilterIcon(page, 0);

        // When
        const searchBtn = page.getByTestId('ui-options-selection-list-select-all');
        await page.getByTestId('ui-options-selection-list-select-all').click();

        // Then
        await expect(page.getByTestId('ui-options-selection-list-available')).toBeEmpty();
        await expect(searchBtn).toBeDisabled();
      });
      test('The dictionary details are different for the same dataset', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await clickNthFilterIcon(page);
        const firstItem = await getOption(page);

        // Then
        const firstItemText: string | null = await firstItem.textContent();
        expect(firstItemText?.trim()).toBe(details[0].values[0]);
        // Close the filter panel
        await clickNthFilterIcon(page);

        // Then Given
        // When
        await clickNthFilterIcon(page, 2);

        // Then: once the first panel has slid shut
        await expect(
          page.getByTestId('ui-options-selection-list-available').getByRole('listitem').first(),
        ).toHaveText(details[2].values[0]);
      });
      test('The dictionary details are cached', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        const requested: (string | null)[] = [];
        page.on('request', (request) => {
          if (request.url().includes('/concepts/detail/')) requested.push(request.postData());
        });
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await clickNthFilterIcon(page);
        let firstItem = await getOption(page);

        // Then
        const firstItemText: string | null = await firstItem.textContent();
        expect(firstItemText?.trim()).toBe(details[0].values[0]);
        // Close the filter panel and wait for it to fully disappear
        await clickNthFilterIcon(page);
        await expect(page.getByTestId('ui-options-selection-list')).toHaveCount(0);

        // Then Given
        // When
        await clickNthFilterIcon(page, 2);

        const secondItem = await getOption(page);
        // Then
        const secondItemText: string | null = await secondItem.textContent();
        expect(secondItemText?.trim()).toBe(details[2].values[0]);

        // Then Given
        await clickNthFilterIcon(page, 2);
        await expect(page.getByTestId('ui-options-selection-list')).toHaveCount(0);

        // When
        await clickNthFilterIcon(page, 0);
        firstItem = await getOption(page);
        // Then
        const sameString: string | null = await firstItem.textContent();
        expect(sameString?.trim()).toBe(details[0].values[0]);
        expect(sameString?.trim()).toBe(firstItemText?.trim());
        expect(requested).toHaveLength(2);
      });
    });
    test.describe('Export Actions', () => {
      test('Clicking the export button flips the icon', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await expect(page.locator('tbody')).toBeVisible();
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        const exportButton = firstRow.locator('td').last().locator('button').last();
        await expect(exportButton).toBeVisible();
        const iconExport = exportButton.locator('i');
        await expect(iconExport).toHaveClass(/fa-right-from-bracket/);

        // Then
        await exportButton.click();
        await expect(iconExport).toHaveClass(/fa-square-check/);
        await exportButton.click();
        await expect(iconExport).toHaveClass(/fa-right-from-bracket/);
      });
      test('Clicking the export button opens result panel', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await expect(page.locator('tbody')).toBeVisible();
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        const exportButton = firstRow.locator('td').last().locator('button').last();
        await exportButton.click();

        // Then
        await expect(page.locator('#results-panel')).toBeVisible();
      });
      test('Clicking the export button opens result panel and the variable show in the list', async ({
        page,
      }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await expect(page.locator('tbody')).toBeVisible();
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        const exportButton = firstRow.locator('td').last().locator('button').last();
        await exportButton.click();

        // Then
        await expect(page.getByTestId('results-exports-header')).toBeVisible();
        await expect(
          page.getByTestId(`results-export-item-${mockData.content[0].conceptPath}`),
        ).toBeVisible();
      });
      test('Clicking an export remove button removes the export', async ({ page }) => {
        //todo check remove button class
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await expect(page.locator('tbody')).toBeVisible();
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        const exportButton = firstRow.locator('td').last().locator('button').last();
        await exportButton.click();
        const addedExport = page.getByTestId(
          `results-export-item-${mockData.content[0].conceptPath}`,
        );
        await expect(addedExport).toBeVisible();
        await addedExport.locator('button').click();
        // Then
        await expect(page.getByTestId('results-exports-header')).not.toBeVisible();
        await expect(addedExport).not.toBeVisible();
      });
      test('Clicking a second export adds a second export', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await expect(page.locator('tbody')).toBeVisible();
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        const exportButton = firstRow.locator('td').last().locator('button').last();
        const firstRow2 = tableBody.locator('tr[id^="explorer-table-row-"]').nth(1);
        const exportButton2 = firstRow2.locator('td').last().locator('button').last();
        await exportButton.click();
        await exportButton2.click();

        // Then
        await expect(page.getByTestId('results-exports-header')).toBeVisible();
        await expect(
          page.getByTestId(`results-export-item-${mockData.content[0].conceptPath}`),
        ).toBeVisible();
        await expect(
          page.getByTestId(`results-export-item-${mockData.content[1].conceptPath}`),
        ).toBeVisible();
      });
      test('Exports remmain after closing and opening the results panel', async ({ page }) => {
        // Given
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await expect(page.locator('tbody')).toBeVisible();
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        const exportButton = firstRow.locator('td').last().locator('button').last();
        const firstRow2 = tableBody.locator('tr[id^="explorer-table-row-"]').nth(1);
        const exportButton2 = firstRow2.locator('td').last().locator('button').last();
        await exportButton.click();
        await exportButton2.click();
        await page.locator('#results-panel-toggle').click();

        // Then
        await expect(page.locator('#results-panel')).not.toBeVisible();
        await page.locator('#results-panel-toggle').click();

        // Then
        await expect(page.locator('#results-panel')).toBeVisible();
        await expect(page.getByTestId('results-exports-header')).toBeVisible();
        await expect(
          page.getByTestId(`results-export-item-${mockData.content[0].conceptPath}`),
        ).toBeVisible();
        await expect(
          page.getByTestId(`results-export-item-${mockData.content[1].conceptPath}`),
        ).toBeVisible();
      });
    });
    test.describe('Hierarchy Actions', () => {
      test.beforeEach(async ({ page }) => {
        await page.route('*/**/picsure/hpds/auth/query/sync', async (route: Route) =>
          route.fulfill({ body: '9999' }),
        );
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);
        // When
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        const hierarchyButton = firstRow.locator('td').last().locator('button').nth(2);
        await hierarchyButton.click();
      });
      test('Hierarchy component shows when action button clicked', async ({ page }) => {
        // When
        await expect(page.locator('tbody')).toBeVisible();
        // Then
        await expect(page.getByTestId('explorer-hierarchy')).toBeVisible();
      });
      test('Hierarchy component is not visible when action button is clicked again', async ({
        page,
      }) => {
        // When
        await expect(page.getByTestId('explorer-hierarchy')).toBeVisible();
        const tableBody = page.locator('tbody');
        const firstRow = tableBody.locator('tr[id^="explorer-table-row-"]').first();
        const hierarchyButton = firstRow.locator('td').last().locator('button').nth(2);
        await hierarchyButton.click();
        // Then
        await expect(page.getByTestId('explorer-hierarchy')).not.toBeVisible();
      });
      test('Hierarchy component data is expected', async ({ page }) => {
        // Then: the tree runs from the shallowest concept down to the selected one
        const radios = page.getByTestId('explorer-hierarchy').getByRole('radio');
        const names = hierarchyResponse.map(({ display, name }) => `${display} (${name})`);
        await expect(radios).toHaveCount(names.length);
        for (const [i, name] of names.entries()) {
          await expect(radios.nth(i)).toHaveAccessibleName(name);
        }
      });
      test("Hierarchy component's last item is the only one selected", async ({ page }) => {
        // Then
        const radios = page.getByTestId('explorer-hierarchy').getByRole('radio');
        await expect(radios).toHaveCount(hierarchyResponse.length);
        for (let i = 0; i < hierarchyResponse.length - 1; i++) {
          await expect(radios.nth(i)).not.toBeChecked();
        }
        await expect(radios.last()).toBeChecked();
      });
      test("Hierarchy component's last radio buttons are selectable", async ({ page }) => {
        // Then
        const radios = page.getByTestId('explorer-hierarchy').getByRole('radio');
        await expect(radios).toHaveCount(hierarchyResponse.length);
        for (let i = 0; i < hierarchyResponse.length; i++) {
          await radios.nth(i).click();
          await expect(radios.nth(i)).toBeChecked();
        }
      });
      test('Says so when the filter cannot be added', async ({ page }) => {
        // Given
        await mockApiFail(page, `${conceptTreePath}/*`, 'failed');
        const hierarchy = page.getByTestId('explorer-hierarchy');

        // When
        await hierarchy.getByTestId('filter-add').click();

        // Then: nothing is added, and the user can try again
        await expect(page.getByTestId('toast-root')).toContainText(
          'Something went wrong when adding the filter.',
        );
        await expect(page.getByTestId(/^results-filter-any-record-of-/)).toHaveCount(0);
        await expect(hierarchy.getByTestId('filter-add')).toBeEnabled();
      });
      test('Refuses a selection of more than 9,500 variables', async ({ page }) => {
        // Given
        const [study, folder, variable] = hierarchyResponse;
        const children = Array.from({ length: 9500 }, (_, i) => ({
          ...variable,
          conceptPath: `${folder.conceptPath}${i}\\`,
        }));
        await mockApiSuccess(page, `${conceptTreePath}/*`, {
          ...study,
          children: [{ ...folder, children }],
        });

        // When
        await page.getByTestId('explorer-hierarchy').getByTestId('filter-add').click();

        // Then
        const modal = page.getByTestId('explorer-hierarchy-error-modal');
        await expect(modal).toContainText('exceeds 9,500 variables');
        await modal.getByRole('button', { name: 'Okay' }).click();
        await expect(modal).toBeHidden();
        await expect(page.getByTestId(/^results-filter-any-record-of-/)).toHaveCount(0);
      });
    });
    test.describe('Hierarchy that fails to load', () => {
      test('Shows an error in the panel', async ({ page }) => {
        // Given
        await mockApiFail(page, `${conceptHierarchyPath}/*`, 'failed');
        await page.goto('/explorer?search=somedata');
        await userIsLoggedIn(page);

        // When
        await page
          .locator('#explorer-table-row-0')
          .locator('td')
          .last()
          .locator('button')
          .nth(2)
          .click();

        // Then
        const hierarchy = page.getByTestId('explorer-hierarchy');
        await expect(hierarchy.getByTestId('ui-error-alert')).toContainText(
          'Error loading hierarchy',
        );
        await expect(hierarchy.getByRole('radio')).toHaveCount(0);
      });
    });
  });
});

test.describe('Explorer for unauthenticated users', () => {
  test.use({ storageState: 'tests/end-to-end/.auth/unauthenticated.json' });
  test('Unauthenticated user can access explorer without being redirected to login', async ({
    page,
  }) => {
    // Given
    // OPEN + OPEN_EXPLORER together are what let an unauthenticated user reach
    // /explorer and use it directly, per "Explore Without Login" (see internal docs):
    // unauthenticated OPEN_EXPLORER users get full search/facets/filtering/genomic/
    // visualization access on this page, with no login gate.
    await mockApiConfig(page, {
      features: [
        { name: 'OPEN', value: 'true' },
        { name: 'OPEN_EXPLORER', value: 'true' },
      ],
    });
    await page.route(facetResultPath, (route: Route) => route.fulfill({ json: facetsResponse }));
    await page.goto('/explorer');

    // Then
    await expect(page).toHaveURL('/explorer');
    await userIsLoggedOut(page);
    await expect(page.locator('#explorer-search-bar')).toBeVisible();
  });

  test('User is prompted to login if not authenticated and explorer is not open', async ({
    page,
  }) => {
    // Given
    // Without OPEN_EXPLORER, /explorer's own layout redirects unauthenticated
    // users to /login (see explorer/+layout.ts).
    await mockApiConfig(page, {
      features: [
        { name: 'OPEN', value: 'true' },
        { name: 'OPEN_EXPLORER', value: 'false' },
      ],
    });
    await page.goto('/explorer');

    // Then
    await expect(page).toHaveURL(/\/login\?redirectTo=%2Fexplorer/);
    await expect(page.getByTestId('toast-root')).toContainText(
      'You must be logged in to access Explore.',
    );
  });
});
