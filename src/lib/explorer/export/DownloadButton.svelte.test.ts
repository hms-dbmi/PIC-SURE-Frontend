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
vi.mock('#lib/telemetry/logger.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/telemetry/logger.ts')>()),
  log: vi.fn(),
}));
import DownloadButton from './DownloadButton.svelte';
import { buildRequest } from '#lib/query/build.ts';
afterEach(() => {
  cleanup();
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
