// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
const mocks = vi.hoisted(() => ({ submitQuery: vi.fn(), createDatasetName: vi.fn() }));
vi.mock('$app/env', () => ({ browser: true }));
vi.mock('#lib/ui/stepper/stepper.svelte.ts', () => ({
  getStepper: () => ({ state: { current: 1 } }),
}));
vi.mock('#lib/api/picsure/query.ts', () => ({ ...mocks }));
vi.mock('#lib/api/picsure/datasets.ts', () => ({ createDatasetName: mocks.createDatasetName }));
vi.mock('#lib/explorer/export/Summary.svelte', async () => ({
  default: (await import('#lib/ui/Loading.svelte')).default,
}));
vi.mock('#lib/telemetry/logger.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/telemetry/logger.ts')>()),
  log: vi.fn(),
}));
import SaveDatasetStep from './SaveDatasetStep.svelte';
import { exportState } from './export.svelte.ts';
afterEach(() => {
  cleanup();
  exportState.resetStepper();
  vi.clearAllMocks();
});
it.each(['missing', 'failed'])('keeps an %s ID unsavable after retry', async (kind) => {
  if (kind === 'missing') mocks.submitQuery.mockResolvedValue({});
  else mocks.submitQuery.mockRejectedValue(new Error('unavailable'));
  exportState.setDatasetName('my dataset');
  render(SaveDatasetStep);
  await screen.findByText(
    'An error occurred while getting the dataset ID. Please try again later.',
  );
  await waitFor(() => expect(mocks.submitQuery).toHaveBeenCalledTimes(2));
  expect(exportState.datasetId).toBeUndefined();
  expect(exportState.canSave).toBe(false);
  await expect(exportState.saveDataset()).rejects.toThrow('No dataset ID provided');
  expect(mocks.createDatasetName).not.toHaveBeenCalled();
});

it('ignores a response from a Save step that was left', async () => {
  let finish: (value: { picsureResultId: string }) => void = () => {};
  mocks.submitQuery.mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const oldVisit = render(SaveDatasetStep);
  oldVisit.unmount();
  mocks.submitQuery.mockResolvedValueOnce({ picsureResultId: 'new' });
  render(SaveDatasetStep);
  await waitFor(() => expect(exportState.datasetId).toBe('new'));
  finish({ picsureResultId: 'old' });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(exportState.datasetId).toBe('new');
});
