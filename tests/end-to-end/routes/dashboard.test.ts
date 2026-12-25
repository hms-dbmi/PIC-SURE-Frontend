import { expect } from '@playwright/test';
import { test, mockApiFail, mockApiSuccess, mockApiConfig } from '../custom-context';

import { studies } from '../../support/data/catalog';
import { dashboard, dashboardDrawer } from '../../support/data/dashboard';
import { userIsLoggedIn } from '../utils';

const dashboardPath = '*/**/picsure/dictionary/dashboard';
const [row] = dashboard.rows;
const drawer = dashboardDrawer(String(row.dataset_id))!;
// A study the user has access to shows a tick in place of its button
const withoutAccess = {
  ...dashboard,
  rows: dashboard.rows.map((study) => ({ ...study, accession: null })),
};

test.use({ storageState: 'tests/end-to-end/.auth/generalUser.json' });

test.describe('Dashboard page', () => {
  test.beforeEach(async ({ page }) => {
    await mockApiConfig(page, {
      features: [
        { name: 'DASHBOARD_DRAWER', value: 'true' },
        { name: 'DASHBOARD', value: 'true' },
      ],
    });
    await mockApiSuccess(page, dashboardPath, dashboard);
  });
  test.describe('Dashboard table', () => {
    test('Has a dashboard once request loads', async ({ page }) => {
      // Given
      await page.goto('/dashboard');
      await userIsLoggedIn(page);

      // Then
      await expect(page.locator('#dashboard-data')).toBeVisible();
    });
    test('Dashboard renders buttons', async ({ page }) => {
      // Given
      await mockApiSuccess(page, dashboardPath, withoutAccess);
      await page.goto('/dashboard');
      await userIsLoggedIn(page);

      // Then
      await expect(page.getByText('More Info')).toHaveCount(dashboard.rows.length);
    });
    test('Studies the user has access to show a tick in place of the button', async ({ page }) => {
      // Given
      await page.goto('/dashboard');
      await userIsLoggedIn(page);

      // Then
      for (const { fullName, authorized } of studies) {
        const study = page.getByRole('row').filter({ hasText: fullName });
        await expect(study.locator('.fa-circle-check')).toHaveCount(authorized ? 1 : 0);
        await expect(study.getByText('More Info')).toHaveCount(authorized ? 0 : 1);
      }
    });
    test('Says so when the dashboard fails to load', async ({ page }) => {
      // Given
      await mockApiFail(page, dashboardPath, 'failed');
      await page.goto('/dashboard');
      await userIsLoggedIn(page);

      // Then
      await expect(page.locator('#dashboard-data').getByTestId('ui-error-alert')).toContainText(
        "We're having trouble fetching the data dashboard items right now.",
      );
      await expect(page.getByTestId('dashboard-table')).toHaveCount(0);
    });
    test('Dashboard renders disabled buttons when link is not available', async ({ page }) => {
      // Given
      await mockApiSuccess(page, dashboardPath, withoutAccess);
      await page.goto('/dashboard');
      await userIsLoggedIn(page);

      // Then
      const unavailableLink = page.getByRole('button', { name: 'More Info' });
      await expect(unavailableLink).toBeDisabled();
      await expect(unavailableLink).toHaveAttribute('title', 'Link not available');

      // When
      await unavailableLink.click({ force: true });

      // Then
      await expect(page).toHaveURL(/\/dashboard$/);
      await expect(page.getByRole('dialog')).not.toBeVisible();
    });
    test('Dashboard rows are clickable and open drawer', async ({ page }) => {
      // Given
      await mockApiSuccess(page, `${dashboardPath}-drawer/${row.dataset_id}`, drawer);
      await page.goto('/dashboard');
      await userIsLoggedIn(page);

      // When
      await page.getByRole('gridcell', { name: String(row.name) }).click();

      // Then
      await expect(page.getByRole('dialog')).toBeVisible();
      await expect(page.getByRole('dialog').getByTestId('dashboard-drawer-title')).toHaveText(
        String(row.name),
      );
    });
    test('Dashboard drawer displays correct data', async ({ page }) => {
      // Given
      await mockApiSuccess(page, `${dashboardPath}-drawer/${row.dataset_id}`, drawer);
      await page.goto('/dashboard');
      await userIsLoggedIn(page);

      // When
      await page.getByRole('gridcell', { name: String(row.name) }).click();

      // Then: every field but the ID and the name, which is already the title
      const shown = Object.entries(drawer).filter(
        ([key]) => !['datasetId', 'studyFullname'].includes(key),
      );
      const fields = page.getByTestId('dashboard-drawer-details').locator('> li');
      await expect(fields).toHaveCount(shown.length);
      for (const [i, [key, value]] of shown.entries()) {
        const label = key.replace(/([A-Z])/g, ' $1').toLowerCase();
        await expect(fields.nth(i).locator('strong')).toHaveText(label);
        for (const text of [value].flat()) await expect(fields.nth(i)).toContainText(String(text));
      }
    });
    test('Dashboard drawer links to more information about the study', async ({ page }) => {
      // Given
      await mockApiSuccess(page, `${dashboardPath}-drawer/${row.dataset_id}`, drawer);
      await page.goto('/dashboard');
      await userIsLoggedIn(page);

      // When
      await page.getByRole('gridcell', { name: String(row.name) }).click();

      // Then
      const link = page.getByRole('dialog').getByRole('link', { name: 'More Info' });
      await expect(link).toHaveAttribute('href', String(row.additional_info_link));
      await expect(link).toHaveAttribute('target', '_blank');
    });
    test('Dashboard drawer has no link when the study has none', async ({ page }) => {
      // Given
      const unlinked = dashboard.rows.find((study) => !study.additional_info_link)!;
      const id = String(unlinked.dataset_id);
      await mockApiSuccess(page, `${dashboardPath}-drawer/${id}`, dashboardDrawer(id));
      await page.goto('/dashboard');
      await userIsLoggedIn(page);

      // When
      await page.getByRole('gridcell', { name: String(unlinked.name) }).click();

      // Then
      await expect(page.getByTestId('dashboard-drawer-details')).toBeVisible();
      await expect(page.getByRole('dialog').getByText('More Info')).toHaveCount(0);
    });
    test('Dashboard drawer says so when the details fail to load', async ({ page }) => {
      // Given
      await mockApiFail(page, `${dashboardPath}-drawer/${row.dataset_id}`, 'failed');
      await page.goto('/dashboard');
      await userIsLoggedIn(page);

      // When
      await page.getByRole('gridcell', { name: String(row.name) }).click();

      // Then
      const drawerPanel = page.getByRole('dialog');
      await expect(drawerPanel.getByTestId('ui-error-alert')).toContainText(
        "We're having trouble fetching the dataset details right now.",
      );
      await expect(drawerPanel.getByTestId('dashboard-drawer-title')).toHaveText(String(row.name));
    });
  });
});

test.describe('Dashboard page with the feature off', () => {
  test('/dashboard redirects to the home page', async ({ page }) => {
    // Given
    await mockApiConfig(page, { features: [{ name: 'DASHBOARD', value: 'false' }] });

    // When
    await page.goto('/dashboard');

    // Then
    await expect(page).toHaveURL('/');
    await expect(page.locator('#dashboard-data')).toBeHidden();
  });
});
