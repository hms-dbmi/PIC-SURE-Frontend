// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
const mocks = vi.hoisted(() => ({
  submitQuery: vi.fn(),
  getQueryStatus: vi.fn(),
  createDatasetName: vi.fn(),
  log: vi.fn(),
}));
vi.mock('$app/env', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/explorer/export/ReviewStep.svelte', () => ({ default: () => {} }));
vi.mock('#lib/explorer/export/TabbedAnalysisStep.svelte', () => ({ default: () => {} }));
vi.mock('#lib/explorer/export/AnalysisPlatformLinks.svelte', () => ({ default: () => {} }));
vi.mock('#lib/auth/components/UserToken.svelte', () => ({ default: () => {} }));
vi.mock('#lib/api/picsure/query.ts', () => ({
  submitQuery: mocks.submitQuery,
  getQueryStatus: mocks.getQueryStatus,
}));
vi.mock('#lib/api/picsure/datasets.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/api/picsure/datasets.ts')>()),
  createDatasetName: mocks.createDatasetName,
}));
vi.mock('#lib/explorer/mode.ts', () => ({ canSample: () => false }));
vi.mock('#lib/telemetry/logger.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/telemetry/logger.ts')>()),
  log: mocks.log,
}));
vi.mock('#lib/query/counts/resultCounts.svelte.ts', () => ({
  resultCountsState: {
    total: 10,
    loading: false,
    ensureLoaded: vi.fn(),
    snapshot: { descriptorKey: 'key', summary: { total: 10, hasError: false } },
  },
}));
vi.mock('#lib/config/config.svelte.ts', () => ({
  config: {
    features: { explorer: { enablePfbExport: false, showTreeStep: false } },
    settings: { exportSystemFields: [], maxDataPointsForExport: 1000, sampleSize: 100 },
  },
}));
import ExportStepper from './ExportStepper.svelte';
import { exportState, mapSearchResultAsExport } from './export.svelte.ts';
import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';

beforeEach(() => {
  exportState.add(mapSearchResultAsExport({ conceptPath: 'age', name: 'Age' } as SearchResult));
  mocks.submitQuery.mockResolvedValue({ picsureResultId: 'id' });
  mocks.getQueryStatus.mockResolvedValue({ status: 'AVAILABLE' });
});

afterEach(() => {
  cleanup();
  exportState.clear();
  exportState.resetStepper();
  vi.clearAllMocks();
});

const next = () => screen.getByRole('button', { name: /Next/ });

async function openDataFormat() {
  render(ExportStepper);
  await fireEvent.click(next());
  await screen.findByText('Choose a Data Format:');
}

it('cleans unfinished progress on each entry while keeping variables and the CSV default', () => {
  for (let visit = 0; visit < 2; visit++) {
    exportState.setDatasetId('old');
    exportState.setDatasetName('old name');
    exportState.setResultType('DATAFRAME_PFB');
    exportState.setSample(true);
    exportState.setDownloadLocked(false);
    const view = render(ExportStepper);
    expect(exportState.datasetId).toBeUndefined();
    expect(exportState.datasetName).toBeUndefined();
    expect(exportState.downloadLocked).toBe(true);
    expect(exportState.resultType).toBe('DATAFRAME');
    expect(exportState.request.query.expectedResultType).toBe('COUNT');
    expect(exportState.variables).toHaveLength(1);
    view.unmount();
  }
});

it('goes from Cohort Details to Data Format to Start Analysis', () => {
  render(ExportStepper);
  const steps = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem');
  expect(steps.map((step) => step.textContent?.trim())).toEqual([
    'Cohort Details',
    'Data Format',
    'Start Analysis',
  ]);
});

it('locks Next until the dataset has a name', async () => {
  await openDataFormat();
  expect(next()).toBeDisabled();

  await fireEvent.input(screen.getByLabelText('Name your dataset'), { target: { value: '  ' } });
  expect(next()).toBeDisabled();

  await fireEvent.input(screen.getByLabelText('Name your dataset'), { target: { value: 'mine' } });
  expect(next()).toBeEnabled();
});

it('saves the named dataset once and opens Start Analysis', async () => {
  await openDataFormat();
  await fireEvent.input(screen.getByLabelText('Name your dataset'), { target: { value: 'mine' } });

  await fireEvent.click(next());
  await fireEvent.click(next());

  await screen.findByText('Start Analysis:');
  expect(mocks.submitQuery).toHaveBeenCalledTimes(1);
  expect(mocks.createDatasetName).toHaveBeenCalledTimes(1);
  expect(mocks.createDatasetName).toHaveBeenCalledWith('id', 'mine');
  expect(exportState.datasetId).toBe('id');
  expect(mocks.log).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'export.stepper_next',
      metadata: { step: 2, stepName: 'start' },
    }),
  );
});

it('ignores a save that finishes after the export page was left', async () => {
  let finish: (value: { picsureResultId: string }) => void = () => {};
  mocks.submitQuery.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
  await openDataFormat();
  await fireEvent.input(screen.getByLabelText('Name your dataset'), { target: { value: 'mine' } });
  await fireEvent.click(next());
  await vi.waitFor(() => expect(mocks.submitQuery).toHaveBeenCalled());

  cleanup();
  finish({ picsureResultId: 'id' });
  await new Promise((resolve) => setTimeout(resolve));

  expect(exportState.datasetId).toBeUndefined();
  expect(mocks.createDatasetName).not.toHaveBeenCalled();
  expect(mocks.getQueryStatus).not.toHaveBeenCalled();
});

it('stays on Data Format with the error when the save fails', async () => {
  mocks.createDatasetName.mockRejectedValue('Name can only contain letters');
  await openDataFormat();
  await fireEvent.input(screen.getByLabelText('Name your dataset'), { target: { value: 'mine' } });

  await fireEvent.click(next());

  expect(await screen.findByText('Name can only contain letters')).toBeTruthy();
  expect(screen.getByText('Choose a Data Format:')).toBeTruthy();
  expect(screen.queryByText('Start Analysis:')).toBeNull();
  expect(next()).toBeEnabled();
  expect(mocks.getQueryStatus).not.toHaveBeenCalled();
});
