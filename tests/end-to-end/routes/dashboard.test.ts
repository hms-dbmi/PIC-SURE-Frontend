import { expect } from '@playwright/test';
import { test, mockApiSuccess, mockApiConfig } from '../custom-context';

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
