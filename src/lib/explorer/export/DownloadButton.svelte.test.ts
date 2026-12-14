// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
const mocks = vi.hoisted(() => ({ getQueryResult: vi.fn(), toastError: vi.fn() }));
vi.mock('#lib/api/picsure/query.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/api/picsure/query.ts')>()),
  getQueryResult: mocks.getQueryResult,
}));
vi.mock('#lib/ui/toaster.ts', () => ({ toaster: { error: mocks.toastError } }));
vi.mock('#lib/config/config.svelte.ts', () => ({
  config: {
    features: { explorer: { allowDownload: true }, confirmDownload: false },
    branding: { explorePage: {} },
  },
}));
vi.mock('#lib/telemetry/logger.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/telemetry/logger.ts')>()),
  log: vi.fn(),
}));
import DownloadButton from './DownloadButton.svelte';
import { buildRequest } from '#lib/query/build.ts';
import { ExportStatusError } from '#lib/api/picsure/query.ts';
import { ApiError } from '#lib/api/errors.ts';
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

it('toasts the not-ready error a capped wait for the export ends with', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.getQueryResult.mockRejectedValue(new ExportStatusError('RUNNING'));
  const query = buildRequest(null);
  query.query.expectedResultType = 'DATAFRAME';
  render(DownloadButton, { query, datasetId: 'id' });
  const button = screen.getByRole('button', { name: 'Download as CSV' });

  await fireEvent.click(button);

  await waitFor(() => expect(button).toBeEnabled());
  expect(mocks.toastError).toHaveBeenCalledWith({
    title: 'Export not ready. Status: RUNNING',
    closable: true,
  });
});

it('saves nothing and toasts nothing once the export has left the page', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
  let finish: { resolve: (csv: string) => void; reject: (error: Error) => void } | undefined;
  mocks.getQueryResult.mockImplementation(
    () => new Promise((resolve, reject) => (finish = { resolve, reject })),
  );
  const query = buildRequest(null);
  query.query.expectedResultType = 'DATAFRAME';
  const first = render(DownloadButton, { query, datasetId: 'id' });
  await fireEvent.click(screen.getByRole('button', { name: 'Download as CSV' }));
  first.unmount();
  finish?.resolve('a,b');

  const second = render(DownloadButton, { query, datasetId: 'id' });
  await fireEvent.click(screen.getByRole('button', { name: 'Download as CSV' }));
  second.unmount();
  finish?.reject(new Error('Failed to fetch'));

  await new Promise((resolve) => setTimeout(resolve));
  expect(click).not.toHaveBeenCalled();
  expect(mocks.toastError).not.toHaveBeenCalled();
});

async function failDownload(error: Error): Promise<void> {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.getQueryResult.mockRejectedValue(error);
  const query = buildRequest(null);
  query.query.expectedResultType = 'DATAFRAME';
  render(DownloadButton, { query, datasetId: 'id' });
  await fireEvent.click(screen.getByRole('button', { name: 'Download as CSV' }));
  await waitFor(() => expect(mocks.toastError).toHaveBeenCalledTimes(1));
}
it.each([
  ['a network error', new Error('Failed to fetch')],
  ['a 500 without a body', new ApiError(500, 'http', undefined, '')],
])('shows the fallback toast for %s', async (_name, error) => {
  await failDownload(error);
  expect(mocks.toastError).toHaveBeenCalledWith({
    title: 'The download failed. Please try again.',
    closable: true,
  });
});
it('shows the error message written for the user instead of the fallback', async () => {
  await failDownload(
    new ApiError(429, 'rate_limited', undefined, 'Too many requests. Wait a minute.'),
  );
  expect(mocks.toastError).toHaveBeenCalledWith({
    title: 'Too many requests. Wait a minute.',
    closable: true,
  });
});
