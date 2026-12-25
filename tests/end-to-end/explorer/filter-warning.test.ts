import { expect, type Page } from '@playwright/test';

import { test, mockApiConfig, mockApiSuccess } from '../custom-context';
import { deniedFilterTree, facetsResponse, searchResults } from '../../support/data/explore';
import { countResultPath, facetResultPath, searchResultPath } from '../../support/paths';

async function seedDeniedFilter(page: Page) {
  await page.addInitScript((tree) => {
    sessionStorage.setItem('filterTree', JSON.stringify(tree));
  }, deniedFilterTree);
}

async function seedHarmonizedFilter(page: Page) {
  await page.addInitScript(() => {
    sessionStorage.setItem(
      'filterTree',
      JSON.stringify({
        uuid: 'root',
        operator: 'AND',
        children: [
          {
            uuid: 'harmonized-filter',
            id: '\\DCC Harmonized data set\\demographic\\race\\',
            filterType: 'Categorical',
            displayType: 'restrict',
            variableName: 'race',
            allowFiltering: true,
            dataset: 'DCC_Harmonized_data_set',
            categoryValues: ['Black or African American'],
          },
        ],
      }),
    );
  });
}

async function seedGenomicFilter(page: Page) {
  await page.addInitScript(() => {
    sessionStorage.setItem(
      'genomicFilters',
      JSON.stringify([
        {
          uuid: 'standalone-genomic-filter',
          id: 'genomic',
          filterType: 'genomic',
          displayType: 'any',
          variableName: 'Genomic Filter',
          description: 'Gene with variant: BRCA1',
          allowFiltering: true,
          dataset: '',
          Gene_with_variant: ['BRCA1'],
        },
      ]),
    );
  });
}

test.describe('Filter warning navigation', () => {
  test.use({ storageState: 'tests/end-to-end/.auth/generalUser.json' });

  test.beforeEach(async ({ page }) => {
    await mockApiConfig(page, {
      features: [{ name: 'DISCOVER', value: 'true' }],
    });
    await mockApiSuccess(page, searchResultPath, searchResults);
    await mockApiSuccess(page, facetResultPath, facetsResponse);
    await mockApiSuccess(page, '*/**/picsure/hpds/open/query/sync', {
      '\\_studies_consents\\': 100,
    });
    // The app may refresh the signed-in user; answer with nothing new so it keeps the stored one
    await mockApiSuccess(page, '*/**/psama/user/me?hasToken', {});
  });

  test('warns before moving from Discover to Explore with an unconsented filter', async ({
    page,
  }) => {
    await seedDeniedFilter(page);

    await page.goto('/discover');
    await page.locator('#app-nav-link-explorer').click();

    await expect(page).toHaveURL(/\/discover$/);
    const warning = page.getByTestId('explorer-filter-warning');
    await expect(warning).toBeVisible();
    await expect(warning).toContainText(
      'You are not authorized to access the data in Explore based on your selected filters.',
    );
  });

  test('warns after leaving Discover before moving to Explore with an unconsented filter', async ({
    page,
  }) => {
    await seedDeniedFilter(page);

    await page.goto('/discover');
    await page.locator('#app-nav-link-api').click();
    await expect(page).toHaveURL(/\/api$/);

    await page.locator('#app-nav-link-explorer').click();

    await expect(page).toHaveURL(/\/api$/);
    await expect(page.getByTestId('explorer-filter-warning')).toBeVisible();
  });

  test('moves from Discover to Explore with a DCC Harmonized filter without warning', async ({
    page,
  }) => {
    await seedHarmonizedFilter(page);
    await mockApiSuccess(page, countResultPath, 565);

    await page.goto('/discover');
    await page.locator('#app-nav-link-explorer').click();

    await expect(page).toHaveURL(/\/explorer$/);
    await expect(page.getByTestId('explorer-filter-warning')).toBeHidden();
  });

  test('returns to Explore from another page without checking the filters again', async ({
    page,
  }) => {
    await seedDeniedFilter(page);
    await mockApiSuccess(page, countResultPath, 565);

    await page.goto('/explorer');
    await page.locator('#app-nav-link-api').click();
    await expect(page).toHaveURL(/\/api$/);

    await page.locator('#app-nav-link-explorer').click();

    await expect(page).toHaveURL(/\/explorer$/);
    await expect(page.getByTestId('explorer-filter-warning')).toBeHidden();
  });

  test('warns on moving to Explore from a page opened fresh with an unconsented filter', async ({
    page,
  }) => {
    await seedDeniedFilter(page);

    await page.goto('/api');
    await page.locator('#app-nav-link-explorer').click();

    await expect(page).toHaveURL(/\/api$/);
    await expect(page.getByTestId('explorer-filter-warning')).toBeVisible();
  });

  test('returns to Explore with a genomic filter without warning', async ({ page }) => {
    await seedGenomicFilter(page);
    await mockApiSuccess(page, countResultPath, 565);

    await page.goto('/api');
    await page.locator('#app-nav-link-explorer').click();

    await expect(page).toHaveURL(/\/explorer$/);
    await expect(page.getByTestId('explorer-filter-warning')).toBeHidden();
  });

  test('warns before moving from Explore to Discover with a SNP filter', async ({ page }) => {
    await mockApiSuccess(page, '*/**/picsure/hpds/query/sync', 100);
    await page.addInitScript(() => {
      sessionStorage.setItem(
        'genomicFilters',
        JSON.stringify([
          {
            uuid: 'snp-filter',
            id: 'snp-variant',
            filterType: 'snp',
            displayType: 'any',
            snpValues: [{ search: 'chr1,12345,A,G', constraint: '0/1' }],
            variableName: 'Variant Filter',
            description: 'chr1,12345,A,G: Heterozygous',
            allowFiltering: true,
            dataset: '',
          },
        ]),
      );
    });

    await page.goto('/explorer');
    await page.locator('#app-nav-link-discover').click();

    await expect(page).toHaveURL(/\/explorer$/);
    const warning = page.getByTestId('explorer-filter-warning');
    await expect(warning).toBeVisible();

    await page.getByRole('button', { name: 'Remove Invalid Filters' }).click();

    await expect(page).toHaveURL(/\/discover$/);
    await expect(warning).toBeHidden();
    expect(await page.evaluate(() => sessionStorage.getItem('genomicFilters'))).toBe('[]');
  });

  test('keeps the warning text until the dialog has closed', async ({ page }) => {
    await seedDeniedFilter(page);
    await page.goto('/discover');
    await page.locator('#app-nav-link-explorer').click();
    const warning = page.getByRole('alertdialog');
    await expect(warning).toBeVisible();
    const shown = (await warning.textContent()) ?? '';

    // Record the dialog's text on every DOM change until it has gone.
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { seenWarnings: string[] }).seenWarnings = seen;
      new MutationObserver(() => {
        const dialog = document.querySelector('[role="alertdialog"]');
        if (dialog) seen.push(dialog.textContent ?? '');
      }).observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
    });
    await page.getByRole('button', { name: 'Back to Discover' }).click();
    await expect(warning).toBeHidden();

    const seen = await page.evaluate(
      () => (window as unknown as { seenWarnings: string[] }).seenWarnings,
    );
    expect(seen.length).toBeGreaterThan(0);
    for (const text of seen) expect(text).toBe(shown);
  });

  [
    { seed: seedDeniedFilter, from: '/discover', to: 'explorer', back: 'Back to Discover' },
    { seed: seedGenomicFilter, from: '/explorer', to: 'discover', back: 'Back to Explore' },
  ].forEach(({ seed, from, to, back }) => {
    test(`does not leave the ${to} link highlighted after choosing ${back}`, async ({
      page,
      browserName,
    }) => {
      await seed(page);

      await page.goto(from);
      const link = page.locator(`#app-nav-link-${to}`);
      const unselectedBackground = await link.evaluate(
        (el) => getComputedStyle(el).backgroundColor,
      );
      await link.click();
      await page.getByRole('button', { name: back }).click();

      await expect(page.getByTestId('explorer-filter-warning')).toBeHidden();
      // WebKit doesn't focus links on click, so there's no link to return focus to.
      if (browserName !== 'webkit') await expect(link).toBeFocused();
      await page.mouse.move(0, 0);
      await expect(link).toHaveCSS('background-color', unselectedBackground);
    });

    [
      { opener: 'keyboard', chooser: 'keyboard', ring: true },
      { opener: 'mouse', chooser: 'keyboard', ring: true },
      { opener: 'keyboard', chooser: 'mouse', ring: false },
    ].forEach(({ opener, chooser, ring }) => {
      test(`returns focus to the ${to} link ${ring ? 'with' : 'without'} a ring after opening with the ${opener} and choosing ${back} with the ${chooser}`, async ({
        page,
        browserName,
      }) => {
        // WebKit doesn't focus links on click, so there's no link to return focus to.
        test.skip(
          opener === 'mouse' && browserName === 'webkit',
          'WebKit leaves a clicked link unfocused',
        );
        await seed(page);

        await page.goto(from);
        const link = page.locator(`#app-nav-link-${to}`);
        const unselectedBackground = await link.evaluate(
          (el) => getComputedStyle(el).backgroundColor,
        );
        if (opener === 'keyboard') await link.press('Enter');
        else await link.click();
        const backButton = page.getByRole('button', { name: back });
        if (chooser === 'keyboard') await backButton.press('Enter');
        else await backButton.click();

        await expect(page.getByTestId('explorer-filter-warning')).toBeHidden();
        await expect(page).toHaveURL(new RegExp(`${from}$`));
        await expect(link).toBeFocused();
        await page.mouse.move(0, 0);
        if (ring) await expect(link).not.toHaveCSS('background-color', unselectedBackground);
        else await expect(link).toHaveCSS('background-color', unselectedBackground);
      });
    });
  });
});
