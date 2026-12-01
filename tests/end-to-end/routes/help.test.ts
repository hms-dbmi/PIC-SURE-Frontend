import { expect } from '@playwright/test';
import { test, mockApiConfig } from '../custom-context';
import type { Branding } from '../../../src/lib/config/branding';
import brandingJson from '../../../src/lib/assets/configuration.json' with { type: 'json' };
const branding: Branding = JSON.parse(JSON.stringify(brandingJson));

test.describe('Help page', () => {
  test('Has a link for each configured help link', async ({ page }) => {
    await mockApiConfig(page, {
      features: [{ name: 'OPEN', value: 'true' }],
    });

    await page.goto('/help');

    const links = branding?.help?.links ?? [];
    expect(links.length).toBeGreaterThan(0);
    for (const { title, url } of links) {
      const card = page
        .locator('.main-content a')
        .filter({ has: page.getByText(title, { exact: true }) });
      await expect(card).toBeVisible();
      await expect(card).toHaveAttribute('href', url);
      await expect(card).toHaveAttribute('target', '_blank');
    }
  });
});
