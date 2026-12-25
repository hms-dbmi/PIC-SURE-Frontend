// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/svelte';

vi.mock('#lib/telemetry/logger.ts', () => ({
  log: vi.fn(),
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createLog: vi.fn((...args: any[]) => args),
  getPageContext: vi.fn(() => 'test-context'),
}));

vi.mock('#lib/auth/session.svelte.ts', () => ({
  session: { isTopAdmin: true, onEnd: () => {} },
}));

vi.mock('#lib/ui/toaster.ts', () => ({
  toaster: { success: vi.fn(), error: vi.fn() },
}));

const psama = vi.hoisted(() => ({
  list: vi.fn(),
  revoke: vi.fn(),
}));

vi.mock('#lib/api/psama/apiKeys.ts', () => ({ ...psama, mintPlatform: vi.fn() }));

import ApiKeyTable from '#lib/admin/apiKeys/ApiKeyTable.svelte';
import type { ApiKeyMetadata } from '#lib/admin/apiKeys/model.ts';
import { ApiError } from '#lib/api/errors.ts';
import {
  activeKey,
  apiKeyPage,
  apiKeys,
  expiredKey,
  revokedKey,
} from '../../../../tests/support/data/apiKeys';

function mockPage(keys: ApiKeyMetadata[]) {
  psama.list.mockResolvedValue(apiKeyPage(keys));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('ApiKeyTable', () => {
  it('renders keys with masked prefix and derived status', async () => {
    mockPage([activeKey, revokedKey, expiredKey]);
    render(ApiKeyTable, { props: { keyType: 'USER', tableName: 'UserApiKeys' } });

    expect(await screen.findByText(`picsure_u_${activeKey.displayPrefix}…`)).toBeInTheDocument();
    expect(screen.getByText(`picsure_p_${revokedKey.displayPrefix}…`)).toBeInTheDocument();
    expect(screen.getByText(`picsure_u_${expiredKey.displayPrefix}…`)).toBeInTheDocument();

    expect(screen.getByText('Active')).toBeInTheDocument();
    expect(screen.getByText('Revoked')).toBeInTheDocument();
    expect(screen.getByText('Expired')).toBeInTheDocument();

    expect(screen.getByText(activeKey.email!)).toBeInTheDocument();
    expect(screen.getAllByText('Never').length).toBeGreaterThan(0);
  });

  it('requests the first server page filtered by its key type', async () => {
    mockPage([activeKey]);
    render(ApiKeyTable, { props: { keyType: 'PLATFORM', tableName: 'PlatformApiKeys' } });

    await screen.findByText(`picsure_u_${activeKey.displayPrefix}…`);
    expect(psama.list).toHaveBeenCalledWith(0, expect.any(Number), 'PLATFORM');
  });

  it('asks the server for the second page and shows only its keys', async () => {
    const userKeys = apiKeys.filter((key) => key.keyType === 'USER');
    psama.list.mockImplementation(async (page: number, size: number) =>
      apiKeyPage(userKeys, page, size),
    );
    const prefixes = (page: number) =>
      apiKeyPage(userKeys, page).keys.map((key) => `picsure_u_${key.displayPrefix}…`);
    expect(prefixes(1)).not.toHaveLength(0);
    render(ApiKeyTable, { props: { keyType: 'USER', tableName: 'UserApiKeys' } });
    await screen.findByText(prefixes(0)[0]);

    await fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));

    await screen.findByText(prefixes(1)[0]);
    expect(psama.list).toHaveBeenLastCalledWith(1, 10, 'USER');
    expect(screen.getAllByText(/^picsure_u_/).map((cell) => cell.textContent?.trim())).toEqual(
      prefixes(1),
    );
  });

  it('only offers revoke on active keys', async () => {
    mockPage([activeKey, revokedKey, expiredKey]);
    render(ApiKeyTable, { props: { keyType: 'USER', tableName: 'UserApiKeys' } });

    await screen.findByText(`picsure_u_${activeKey.displayPrefix}…`);
    expect(
      screen.getByTestId(`admin-api-key-revoke-${activeKey.uuid}-trigger`),
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId(`admin-api-key-revoke-${revokedKey.uuid}-trigger`),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId(`admin-api-key-revoke-${expiredKey.uuid}-trigger`),
    ).not.toBeInTheDocument();
  });

  it('revokes a key through the confirmation dialog and refreshes the list', async () => {
    mockPage([activeKey]);
    psama.revoke.mockImplementation(async () => {
      psama.list.mockResolvedValue({
        keys: [{ ...activeKey, revokedAt: '2026-07-14T00:00:00Z' }],
        totalCount: 1,
        page: 0,
        size: 10,
      });
      return { ...activeKey, revokedAt: '2026-07-14T00:00:00Z' };
    });
    render(ApiKeyTable, { props: { keyType: 'USER', tableName: 'UserApiKeys' } });

    await fireEvent.click(
      await screen.findByTestId(`admin-api-key-revoke-${activeKey.uuid}-trigger`),
    );

    const dialog = await screen.findByTestId(`admin-api-key-revoke-${activeKey.uuid}`);
    expect(dialog).toHaveTextContent('permanent and cannot be undone');

    await fireEvent.click(within(dialog).getByRole('button', { name: 'Revoke' }));

    expect(psama.revoke).toHaveBeenCalledWith(activeKey.uuid);
    expect(await screen.findByText('Revoked')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByTestId(`admin-api-key-revoke-${activeKey.uuid}-trigger`),
      ).not.toBeInTheDocument(),
    );
  });

  it('shows an inline alert when loading the list fails', async () => {
    const body = { errorType: 'error', message: 'list failed' };
    psama.list.mockRejectedValue(new ApiError(400, 'http', body, JSON.stringify(body)));
    render(ApiKeyTable, { props: { keyType: 'USER', tableName: 'UserApiKeys' } });

    const alert = await screen.findByTestId('admin-api-key-list-error');
    expect(alert).toHaveTextContent('list failed');
  });
});
