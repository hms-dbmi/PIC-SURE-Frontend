import { expect } from '@playwright/test';
import {
  test,
  mockApiSuccess,
  mockApiFail,
  mockApiConfig,
  tokenOnlyState,
} from '../custom-context';

import { userConsents } from '../../support/data/catalog';
import { dashboard } from '../../support/data/dashboard';
import { searchResults } from '../../support/data/explore';
import { picsureUser } from '../../support/data/users';
import { facetResultPath, searchResultPath } from '../../support/paths';
import { reloadStateWithoutAccess, userIsLoggedIn } from '../utils';

test.use({ storageState: 'tests/end-to-end/.auth/generalUser.json' });

const consentsPath = '*/**/psama/user/me/consents';

test.describe('Access unavailable', () => {
  test.beforeEach(async ({ page }) => {
    await mockApiConfig(page, {
      features: [
        { name: 'DASHBOARD', value: 'true' },
        { name: 'DASHBOARD_DRAWER', value: 'true' },
      ],
    });
    await mockApiSuccess(page, '*/**/picsure/dictionary/dashboard', dashboard);
    await mockApiSuccess(page, searchResultPath, searchResults);
    await mockApiSuccess(page, facetResultPath, []);
  });

  test('failing consents on login warns the user instead of failing silently', async ({ page }) => {
    await reloadStateWithoutAccess(page);
    await mockApiFail(page, consentsPath, 'connectionfailed');

    await page.goto('/dashboard');
    await userIsLoggedIn(page);

    const toast = page.getByTestId('toast-root');
    await expect(toast).toBeVisible();
    await expect(toast).toHaveAttribute('data-type', 'error');
    await expect(toast).toContainText('could not load which studies you have access to');
  });

  test('dictionary search stays closed rather than returning every concept', async ({ page }) => {
    await reloadStateWithoutAccess(page);
    await mockApiFail(page, consentsPath, 'connectionfailed');

    let conceptRequests = 0;
    await page.route('**/picsure/dictionary/concepts**', (route) => {
      conceptRequests++;
      return route.abort();
    });

    await page.goto('/explorer?search=age');
    await userIsLoggedIn(page);

    await expect(page.getByTestId('toast-root')).toContainText(
      'could not load which studies you have access to',
    );
    // An empty consents list would make the dictionary return everything, so expect none.
    expect(conceptRequests).toBe(0);
  });

  test('access loads normally when the endpoint works', async ({ page }) => {
    await page.goto('/dashboard');
    await userIsLoggedIn(page);

    await expect(page.locator('#dashboard-data')).toBeVisible();
    await expect(page.getByTestId('toast-root')).not.toBeVisible();
  });
});

test.describe('A fresh tab', () => {
  test.use({ storageState: tokenOnlyState('tests/end-to-end/.auth/generalUser.json') });

  test('searches with the consents once the profile has loaded', async ({ page }) => {
    await mockApiConfig(page);
    await mockApiSuccess(page, facetResultPath, []);
    await mockApiSuccess(page, consentsPath, { consents: userConsents });
    await page.route('*/**/psama/user/me', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.fulfill({ json: picsureUser });
    });
    const sentConsents: unknown[] = [];
    await page.route('**/picsure/dictionary/concepts**', (route) => {
      sentConsents.push(route.request().postDataJSON()?.consents);
      return route.fulfill({ json: searchResults });
    });

    await page.goto('/explorer?search=age');
    await userIsLoggedIn(page);

    await expect.poll(() => sentConsents).toContainEqual(userConsents);
    await expect(page.getByTestId('toast-root')).not.toBeVisible();
  });
});
