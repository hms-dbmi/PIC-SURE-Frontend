// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';
import { flushSync } from 'svelte';
import Page from './+page.svelte';

const state = $state({
  url: new URL('http://localhost/admin/configuration?tab=branding'),
  profile: { top: true },
  terms: true,
});
vi.mock('$app/state', () => ({
  page: {
    get url() {
      return state.url;
    },
    state: {},
  },
}));
vi.mock('$app/navigation', () => ({
  beforeNavigate: vi.fn(),
  afterNavigate: vi.fn(),
  goto: vi.fn(),
  replaceState: vi.fn(),
}));
vi.mock('#lib/auth/session.svelte.ts', () => ({
  session: {
    get isTopAdmin() {
      return state.profile.top;
    },
    onEnd: vi.fn(),
  },
}));
vi.mock('#lib/config/config.svelte.ts', () => ({
  config: {
    features: {
      get termsOfService() {
        return state.terms;
      },
    },
    branding: { applicationName: 'Test' },
  },
}));
vi.mock('#lib/admin/entities.ts', () => {
  const store = () => ({ load: vi.fn().mockResolvedValue(undefined), items: [] });
  return { roles: store(), privileges: store(), applications: store(), connections: store() };
});
vi.mock(
  '#lib/admin/settings/ConfigKindTab.svelte',
  () => import('../../../../../../../tests/support/fixtures/StubComponent.svelte'),
);
vi.mock(
  '#lib/banners/components/admin/BannerManagementView.svelte',
  () => import('../../../../../../../tests/support/fixtures/StubComponent.svelte'),
);
vi.mock(
  '#lib/admin/apiKeys/ApiKeysPanel.svelte',
  () => import('../../../../../../../tests/support/fixtures/StubComponent.svelte'),
);
vi.mock(
  '#lib/admin/terms/TermsEditor.svelte',
  () => import('../../../../../../../tests/support/fixtures/StubComponent.svelte'),
);

it('keeps a clicked tab after profile writes, follows navigation, and falls back when hidden', async () => {
  render(Page);
  const tab = (name: string) => screen.getByRole('tab', { name });
  await fireEvent.click(tab('Terms of Service'));
  expect(tab('Terms of Service')).toHaveAttribute('aria-selected', 'true');
  flushSync(() => {
    state.profile = { top: true };
  });
  expect(tab('Terms of Service')).toHaveAttribute('aria-selected', 'true');
  flushSync(() => {
    state.url = new URL('http://localhost/admin/configuration?tab=settings');
  });
  expect(tab('Settings & Features')).toHaveAttribute('aria-selected', 'true');
  await fireEvent.click(tab('Terms of Service'));
  flushSync(() => {
    state.terms = false;
  });
  expect(tab('Access Control')).toHaveAttribute('aria-selected', 'true');
});
