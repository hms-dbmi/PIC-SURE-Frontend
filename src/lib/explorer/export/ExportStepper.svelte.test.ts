// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/svelte';
const mocks = vi.hoisted(() => ({
  submitQuery: vi.fn(),
  goto: vi.fn(),
  waitUntilReady: vi.fn(),
  createDatasetName: vi.fn(),
  log: vi.fn(),
  canSample: false,
  features: {
    analyzeApi: true,
    explorer: { enablePfbExport: false, showTreeStep: false, allowDownload: true },
  },
  explorePage: {
    analysisSteps: { workspace: 'Create a workspace.' },
    goTo: { links: [] },
    codeBlocks: { PythonExport: 'queryID = "{{queryId}}"', RExport: '' },
  },
}));
vi.mock('$app/env', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('#lib/explorer/export/ReviewStep.svelte', () => ({ default: () => {} }));
vi.mock('#lib/explorer/export/AnalysisPlatformLinks.svelte', () => ({ default: () => {} }));
vi.mock('#lib/auth/components/UserToken.svelte', () => ({ default: () => {} }));
vi.mock('#lib/api/picsure/query.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/api/picsure/query.ts')>()),
  submitQuery: mocks.submitQuery,
  waitUntilReady: mocks.waitUntilReady,
}));
vi.mock('#lib/api/picsure/datasets.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/api/picsure/datasets.ts')>()),
  createDatasetName: mocks.createDatasetName,
}));
vi.mock('#lib/explorer/mode.ts', () => ({ canSample: () => mocks.canSample }));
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
    features: mocks.features,
    branding: { explorePage: mocks.explorePage },
    settings: { exportSystemFields: [], maxDataPointsForExport: 1000, sampleSize: 4 },
  },
}));
import ExportStepper from './ExportStepper.svelte';
import { exportState, mapSearchResultAsExport } from './export.svelte.ts';
import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';
import { createQuery } from '#lib/query/query.ts';
import type { SavedDatasetExport } from '#lib/explorer/export/export.svelte.ts';
import { makeSavedExport } from '../../../../tests/support/fixtures/datasets.ts';

beforeEach(() => {
  exportState.add(mapSearchResultAsExport({ conceptPath: 'age', name: 'Age' } as SearchResult));
  mocks.submitQuery.mockResolvedValue({ picsureResultId: 'id' });
  mocks.waitUntilReady.mockResolvedValue({ status: 'AVAILABLE' });
  mocks.createDatasetName.mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  mocks.canSample = false;
  mocks.features.analyzeApi = true;
  mocks.features.explorer.allowDownload = true;
  mocks.features.explorer.enablePfbExport = false;
  mocks.features.explorer.showTreeStep = false;
  mocks.explorePage.analysisSteps.workspace = 'Create a workspace.';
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

  await screen.findByText('Start Analysis: Follow these three steps to start your analysis.');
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

it('names the dataset once when Back changes only the format', async () => {
  mocks.features.explorer.enablePfbExport = true;
  mocks.submitQuery.mockImplementation(async ({ query }) => ({
    picsureResultId: query.expectedResultType === 'DATAFRAME_PFB' ? 'pfb-id' : 'csv-id',
  }));
  await openDataFormat();
  await fireEvent.input(screen.getByLabelText('Name your dataset'), { target: { value: 'mine' } });
  await fireEvent.click(next());
  await screen.findByText('Start Analysis: Follow these three steps to start your analysis.');

  await fireEvent.click(screen.getByRole('button', { name: /Back/ }));
  await fireEvent.click(screen.getByRole('radio', { name: /PFB/ }));
  await fireEvent.click(next());

  await vi.waitFor(() => expect(exportState.datasetId).toBe('pfb-id'));
  expect(mocks.submitQuery).toHaveBeenCalledTimes(2);
  expect(mocks.submitQuery.mock.calls[1][0].query.expectedResultType).toBe('DATAFRAME_PFB');
  expect(mocks.createDatasetName).toHaveBeenCalledTimes(1);
  expect(mocks.createDatasetName).toHaveBeenCalledWith('csv-id', 'mine');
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
  expect(mocks.waitUntilReady).not.toHaveBeenCalled();
});

it('stays on Data Format with the error when the save fails', async () => {
  mocks.createDatasetName.mockRejectedValue('Name can only contain letters');
  await openDataFormat();
  await fireEvent.input(screen.getByLabelText('Name your dataset'), { target: { value: 'mine' } });

  await fireEvent.click(next());

  expect(await screen.findByText('Name can only contain letters')).toBeTruthy();
  expect(screen.getByText('Choose a Data Format:')).toBeTruthy();
  expect(screen.queryByText(/^Start Analysis:/)).toBeNull();
  expect(next()).toBeEnabled();
  expect(mocks.waitUntilReady).not.toHaveBeenCalled();
});

async function openStartAnalysis({ sample = false } = {}) {
  await openDataFormat();
  await fireEvent.input(screen.getByLabelText('Name your dataset'), { target: { value: 'mine' } });
  if (sample) exportState.setSample(true);
  await fireEvent.click(next());
  await screen.findByText(/^Start Analysis:/);
  await screen.findByRole('button', { name: 'Download as CSV' });
}

const heading = () => document.querySelector('header.step-header')?.textContent;
const stats = () =>
  document.getElementById('export-summary-stats')?.textContent?.replace(/\s+/g, ' ').trim();
const cell = (testId: string) =>
  screen.getByTestId(testId).textContent?.replace(/\s+/g, ' ').trim();

it('heads Start Analysis with the step count, then the summary and dataset table', async () => {
  await openStartAnalysis();

  expect(heading()).toBe('Start Analysis: Follow these three steps to start your analysis.');
  expect(screen.getByTestId('export-dataset-summary')).toBeTruthy();
  expect(cell('export-dataset-name')).toBe('mine');
  expect(cell('export-dataset-id')).toBe('id');
  expect(screen.getByRole('button', { name: 'Copy Dataset ID' })).toBeTruthy();
  expect(cell('export-dataset-data')).toBe('Data Frame or CSV · Full Dataset (10 participants)');
  expect(stats()).toBe('10 participants · 1 variable selected · 10 data points');
});

it('counts only the steps that show', async () => {
  mocks.explorePage.analysisSteps.workspace = '';
  await openStartAnalysis();
  expect(heading()).toBe('Start Analysis: Follow these two steps to start your analysis.');
});

it('counts the one remaining step without the analysis API', async () => {
  mocks.features.analyzeApi = false;
  await openStartAnalysis();
  expect(heading()).toBe('Start Analysis: Follow this step to start your analysis.');
});

it('quotes the sample size for a sample export', async () => {
  mocks.canSample = true;
  await openStartAnalysis({ sample: true });

  expect(cell('export-dataset-data')).toBe('Data Frame or CSV · Sample Dataset (4 participants)');
  expect(stats()).toBe('4 participants · 1 variable selected · 4 data points');
});

it('puts Download at the bottom, once, after the steps', async () => {
  await openStartAnalysis();

  const downloads = screen.getAllByRole('button', { name: 'Download as CSV' });
  expect(downloads).toHaveLength(1);
  const steps = screen.getAllByTestId('analysis-step');
  expect(
    steps.at(-1)!.compareDocumentPosition(downloads[0]) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it('shows no Download when downloads are off', async () => {
  mocks.features.explorer.allowDownload = false;
  await openDataFormat();
  await fireEvent.input(screen.getByLabelText('Name your dataset'), { target: { value: 'mine' } });
  await fireEvent.click(next());
  await screen.findAllByTestId('analysis-step');

  expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();
});

async function openPfbStartAnalysis() {
  mocks.features.explorer.enablePfbExport = true;
  await openDataFormat();
  await fireEvent.input(screen.getByLabelText('Name your dataset'), { target: { value: 'mine' } });
  exportState.setResultType('DATAFRAME_PFB');
  await fireEvent.click(next());
  await screen.findAllByTestId('analysis-step');
}

it('gives PFB two steps under the summary and table, then one Download at the bottom', async () => {
  await openPfbStartAnalysis();

  expect(heading()).toBe('Start Analysis: Follow these two steps to start your analysis.');
  expect(cell('export-dataset-data')).toBe('PFB · Full Dataset (10 participants)');
  const steps = screen.getAllByTestId('analysis-step');
  expect(steps).toHaveLength(2);
  const downloads = screen.getAllByRole('button', { name: 'Download as PFB' });
  expect(downloads).toHaveLength(1);
  expect(
    steps.at(-1)!.compareDocumentPosition(downloads[0]) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it('counts only the PFB steps that show', async () => {
  mocks.explorePage.analysisSteps.workspace = '';
  await openPfbStartAnalysis();
  expect(heading()).toBe('Start Analysis: Follow this step to start your analysis.');
});

describe('an export that ran under changed access', () => {
  const startAnalysis = async (status: object) => {
    mocks.waitUntilReady.mockResolvedValue({ status: 'AVAILABLE', ...status });
    await openDataFormat();
    await fireEvent.input(screen.getByLabelText('Name your dataset'), {
      target: { value: 'mine' },
    });
    await fireEvent.click(next());
    await fireEvent.click(next());
    await screen.findByRole('button', { name: 'Download as CSV' });
  };

  it('warns above the steps with the date of the run before', async () => {
    const previousRunAt = new Date(2026, 10, 4, 12).getTime();
    await startAnalysis({ lastRunTrigger: 'CONSENT_CHANGE', previousRunAt });

    const alert = screen.getByRole('status');
    expect(alert.textContent).toContain('Your data access has changed since 4 November 2026');
    expect(alert.textContent).toContain('Files you downloaded before are unchanged.');
    expect(
      alert.compareDocumentPosition(screen.getAllByTestId('analysis-step')[0]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('warns without a date when the backend has none', async () => {
    await startAnalysis({ lastRunTrigger: 'CONSENT_CHANGE' });
    expect(screen.getByTestId('export-access-changed').textContent).toContain(
      'Your data access has changed since your last export',
    );
  });

  it('says nothing for any other run', async () => {
    await startAnalysis({ lastRunTrigger: 'RESUBMIT', previousRunAt: 1793750400000 });
    expect(screen.queryByTestId('export-access-changed')).toBeNull();
  });
});

describe('exporting a saved dataset again', () => {
  const saved = (fields: Partial<SavedDatasetExport> = {}) =>
    makeSavedExport({
      query: createQuery({ select: ['\\height\\'] }),
      participants: 10,
      ...fields,
    });

  it('opens at Data Format with the saved name, without Select Variables', async () => {
    mocks.features.explorer.showTreeStep = true;
    render(ExportStepper, { saved: saved() });

    expect(await screen.findByText('Choose a Data Format:')).toBeTruthy();
    const steps = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem');
    expect(steps.map((step) => step.textContent?.trim())).toEqual([
      'Cohort Details',
      'Data Format',
      'Start Analysis',
    ]);
    expect(exportState.datasetName).toBe('saved cohort');
    expect(next()).toBeEnabled();
  });

  it('submits the stored query without naming a dataset, then returns to it on Done', async () => {
    render(ExportStepper, { saved: saved() });
    await screen.findByText('Choose a Data Format:');

    await fireEvent.click(next());
    await screen.findByRole('button', { name: 'Download as CSV' });

    expect(mocks.submitQuery).toHaveBeenCalledExactlyOnceWith({
      query: expect.objectContaining({ select: ['\\height\\'], expectedResultType: 'DATAFRAME' }),
    });
    expect(mocks.createDatasetName).not.toHaveBeenCalled();
    expect(cell('export-dataset-name')).toBe('saved cohort');

    await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(mocks.goto).toHaveBeenCalledExactlyOnceWith('/dataset/ds-uuid');
    expect(exportState.savedDataset).toBeUndefined();
  });

  it('explains on Data Format and holds Next when the cohort now matches nobody', async () => {
    render(ExportStepper, { saved: saved({ participants: 0 }) });
    await screen.findByText('Choose a Data Format:');

    const info = screen.getByTestId('export-no-participants');
    within(info).getByText(
      'No participants matched. You no longer have access to the studies this cohort was built from.',
    );
    expect(next()).toBeDisabled();
    expect(mocks.submitQuery).not.toHaveBeenCalled();
  });

  it("goes Back to the dataset when its participants can't be counted", async () => {
    render(ExportStepper, { saved: saved({ participants: undefined }) });

    const warning = await screen.findByTestId('export-format-error');
    expect(warning.textContent).toContain("We couldn't count the participants in your cohort");
    expect(next()).toBeDisabled();

    await fireEvent.click(within(warning).getByRole('button', { name: 'Back' }));
    expect(mocks.goto).toHaveBeenCalledExactlyOnceWith('/dataset/ds-uuid');
  });
});
