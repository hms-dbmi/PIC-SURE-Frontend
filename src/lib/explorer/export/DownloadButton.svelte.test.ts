// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
const mocks = vi.hoisted(() => ({ getQueryResult: vi.fn() }));
vi.mock('#lib/api/picsure/query.ts', () => mocks);
vi.mock('#lib/config/config.svelte.ts', () => ({
  config: {
    features: { explorer: { allowDownload: true }, confirmDownload: false },
    branding: { explorePage: {} },
  },
}));
vi.mock('#lib/ui/toaster.ts', () => ({ toaster: { error: vi.fn() } }));
vi.mock('#lib/telemetry/logger.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/telemetry/logger.ts')>()),
  log: vi.fn(),
}));
import DownloadButton from './DownloadButton.svelte';
import { ApiError } from '#lib/api/errors.ts';
import { toaster } from '#lib/ui/toaster.ts';
import { buildRequest } from '#lib/query/build.ts';
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.restoreAllMocks();
});
it('blocks a second download and enables retry after failure', async () => {
  let rejectDownload: (error: Error) => void = () => {};
  mocks.getQueryResult.mockReturnValue(
    new Promise((_resolve, reject) => {
      rejectDownload = reject;
    }),
  );
  const query = buildRequest(null);
  query.query.expectedResultType = 'DATAFRAME';
  render(DownloadButton, { query, datasetId: 'id' });
  const button = screen.getByRole('button', { name: 'Download as CSV' });
  await fireEvent.click(button);
  expect(button).toBeDisabled();
  await fireEvent.click(button);
  expect(mocks.getQueryResult).toHaveBeenCalledTimes(1);
  rejectDownload(new Error('unavailable'));
  await waitFor(() => expect(button).toBeEnabled());
});

async function failDownload(error: Error): Promise<void> {
  mocks.getQueryResult.mockRejectedValue(error);
  const query = buildRequest(null);
  query.query.expectedResultType = 'DATAFRAME';
  render(DownloadButton, { query, datasetId: 'id' });
  await fireEvent.click(screen.getByRole('button', { name: 'Download as CSV' }));
  await waitFor(() => expect(toaster.error).toHaveBeenCalledTimes(1));
}
it.each([
  ['a network error', new Error('Failed to fetch')],
  ['a 500 without a body', new ApiError(500, 'http', undefined, '')],
])('shows the fallback toast for %s', async (_name, error) => {
  await failDownload(error);
  expect(toaster.error).toHaveBeenCalledWith({
    title: 'The download failed. Please try again.',
    closable: true,
  });
});
it('shows the error message written for the user instead of the fallback', async () => {
  await failDownload(
    new ApiError(429, 'rate_limited', undefined, 'Too many requests. Wait a minute.'),
  );
  expect(toaster.error).toHaveBeenCalledWith({
    title: 'Too many requests. Wait a minute.',
    closable: true,
  });
});
