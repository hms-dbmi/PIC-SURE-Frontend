import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  waitUntilReady: vi.fn(),
  submitQuery: vi.fn(),
  createDatasetName: vi.fn(),
  canSample: false,
  log: vi.fn(),
  total: 100 as unknown,
  countStatus: 'loaded',
  settings: { maxDataPointsForExport: 0, exportSystemFields: ['\\_consents\\'] },
  discardListeners: [] as Array<() => (() => void) | void>,
  endListeners: [] as Array<() => void>,
  ended: new AbortController(),
}));

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('#lib/auth/session.svelte.ts', () => ({
  session: {
    onQueryDiscard: (listener: () => (() => void) | void) => {
      mocks.discardListeners.push(listener);
      return () => {};
    },
    onEnd: (listener: () => void) => {
      mocks.endListeners.push(listener);
      return () => {};
    },
    get endSignal() {
      return mocks.ended.signal;
    },
  },
}));
vi.mock('#lib/api/picsure/query.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/api/picsure/query.ts')>()),
  waitUntilReady: mocks.waitUntilReady,
  submitQuery: mocks.submitQuery,
}));
vi.mock('#lib/explorer/mode.ts', () => ({ canSample: () => mocks.canSample }));
vi.mock('#lib/telemetry/logger.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/telemetry/logger.ts')>()),
  log: mocks.log,
}));
vi.mock('#lib/api/picsure/datasets.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/api/picsure/datasets.ts')>()),
  createDatasetName: mocks.createDatasetName,
}));
vi.mock('#lib/query/counts/resultCounts.svelte.ts', () => ({
  resultCountsState: {
    get total() {
      return mocks.total;
    },
    get loading() {
      return mocks.countStatus === 'loading';
    },
    get snapshot() {
      return {
        descriptorKey: mocks.countStatus === 'idle' ? '' : 'key',
        summary: { hasError: mocks.countStatus === 'error' },
      };
    },
  },
}));
vi.mock('#lib/config/config.svelte.ts', () => ({
  config: {
    get settings() {
      return mocks.settings;
    },
  },
}));

import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';
import { ExportStatusError } from '#lib/api/picsure/query.ts';
import {
  exportState,
  mapSearchResultAsExport,
  type SavedDatasetExport,
} from '#lib/explorer/export/export.svelte.ts';
import { explorerPanel } from '#lib/explorer/panel.svelte.ts';
import { buildRequest } from '#lib/query/build.ts';
import { createQuery, toQueryJson } from '#lib/query/query.ts';
import { makeSavedExport } from '../../../../tests/support/fixtures/datasets.ts';

const endSession = () => {
  mocks.ended.abort();
  mocks.ended = new AbortController();
  mocks.endListeners.forEach((listener) => listener());
};

const variable = (conceptPath: string, studyId?: string) => ({
  ...mapSearchResultAsExport({ conceptPath, name: conceptPath } as SearchResult),
  studyId,
});

beforeEach(() => {
  mocks.total = 100;
  mocks.countStatus = 'loaded';
  mocks.settings.maxDataPointsForExport = 0;
  mocks.canSample = false;
});

afterEach(() => {
  exportState.clear();
  exportState.resetStepper();
  explorerPanel.hide();
  vi.clearAllMocks();
});

describe('the variables to export', () => {
  it('are added once per concept path', () => {
    exportState.add(variable('\\a\\'));
    exportState.add(variable('\\a\\'));
    exportState.addAll([variable('\\a\\'), variable('\\b\\')]);

    expect(exportState.variables.map((v) => v.conceptPath)).toEqual(['\\a\\', '\\b\\']);
  });

  it('remove a study’s variables with the study', () => {
    const study = variable('\\study\\');
    exportState.addAll([study, variable('\\study\\x\\', study.id), variable('\\other\\')]);

    exportState.removeById(study.id);

    expect(exportState.variables.map((v) => v.conceptPath)).toEqual(['\\other\\']);
  });

  it('open the results panel when there are some to list', () => {
    exportState.clear();
    expect(explorerPanel.open).toBe(false);

    exportState.add(variable('\\a\\'));

    expect(explorerPanel.open).toBe(true);
  });
});

describe('the variables to export after a logout that discards the query', () => {
  /** Discards the query as a logout does. Returns what runs once the logout has navigated. */
  function discardQuery() {
    const lifts = mocks.discardListeners.map((listener) => listener());
    return () => lifts.forEach((lift) => lift?.());
  }

  it('are kept until the logout navigates', () => {
    exportState.add(variable('\\a\\'));

    discardQuery();

    expect(exportState.variables).toHaveLength(1);
  });

  it('are cleared once the logout navigates', () => {
    exportState.add(variable('\\a\\'));

    discardQuery()();

    expect(exportState.variables).toEqual([]);
  });
});

/** Sets the request as the stepper does: the cohort's filters with their concepts selected. */
function filterOn(...concepts: string[]) {
  exportState.setRequest(buildRequest(null, 'COUNT', (q) => ({ ...q, select: concepts })));
}

describe('the variable count', () => {
  it('counts a concept that is both a filter and an added variable once', () => {
    filterOn('\\a\\');
    exportState.add(variable('\\a\\'));

    expect(exportState.variableCount).toBe(1);
  });

  // The stepper expands an any-record-of filter into its concepts (build.test.ts covers that).
  it('counts each concept of an any-record-of filter once, even one also added', () => {
    filterOn('\\b\\', '\\c\\');
    exportState.add(variable('\\c\\'));

    expect(exportState.variableCount).toBe(2);
  });

  it('leaves out the system fields every export has', () => {
    exportState.add(variable('\\a\\'));

    expect(exportState.select).toContain('\\_consents\\');
    expect(exportState.variableCount).toBe(1);
  });
});

describe('the data limit', () => {
  it('compares participants times distinct variables with the configured maximum', () => {
    mocks.settings.maxDataPointsForExport = 300;
    filterOn('\\f1\\', '\\f2\\', '\\a\\');
    exportState.add(variable('\\a\\'));

    expect(exportState.variableCount).toBe(3);
    expect(exportState.dataPoints).toBe(300);
    expect(exportState.sizeCheck).toBe('ok');

    exportState.add(variable('\\b\\'));

    expect(exportState.sizeCheck).toBe('over');
  });

  it('does not count a filter that is also an added variable twice against it', () => {
    mocks.settings.maxDataPointsForExport = 100;
    filterOn('\\a\\');
    exportState.add(variable('\\a\\'));

    expect(exportState.sizeCheck).toBe('ok');
  });

  it('is a million when not configured', () => {
    expect(exportState.maxDataPoints).toBe(1000000);
  });

  it('is unknown when the participant count is not a number', () => {
    mocks.total = '< 10';

    expect(exportState.sizeCheck).toBe('unknown');
  });

  it('holds the export until a participant count arrives, and after one failed', () => {
    mocks.total = 0;
    mocks.countStatus = 'idle';
    expect(exportState.sizeCheck).toBe('pending');

    mocks.countStatus = 'loading';
    expect(exportState.sizeCheck).toBe('pending');

    mocks.countStatus = 'error';
    expect(exportState.sizeCheck).toBe('unknown');
  });
});

describe('saving the dataset', () => {
  beforeEach(() => {
    mocks.submitQuery.mockResolvedValue({ picsureResultId: 'id' });
    exportState.setRequest(buildRequest(null, 'COUNT', (q) => ({ ...q, select: ['\\filter\\'] })));
    exportState.add(variable('\\age\\'));
    exportState.setDatasetName('my set');
  });

  function submittedBody() {
    return JSON.stringify(mocks.submitQuery.mock.calls[0][0]);
  }

  // The exact bodies the old Save Dataset step sent; a full export must keep sending them.
  it.each([
    [
      'DATAFRAME',
      '{"query":{"select":["\\\\_consents\\\\","\\\\filter\\\\","\\\\age\\\\"],"authorizationFilters":[],"phenotypicClause":null,"genomicFilters":[],"expectedResultType":"DATAFRAME","picsureId":null,"id":null}}',
    ],
    [
      'DATAFRAME_PFB',
      '{"query":{"select":["\\\\_consents\\\\","\\\\filter\\\\","\\\\age\\\\"],"authorizationFilters":[],"phenotypicClause":null,"genomicFilters":[],"expectedResultType":"DATAFRAME_PFB","picsureId":null,"id":null}}',
    ],
  ] as const)('sends a full %s export with the same body as before', async (type, body) => {
    mocks.canSample = true;
    exportState.setResultType(type);

    expect(await exportState.saveDataset()).toBe(true);

    expect(submittedBody()).toBe(body);
    expect(mocks.createDatasetName).toHaveBeenCalledWith('id', 'my set');
    expect(exportState.datasetId).toBe('id');
    expect(exportState.request.query.expectedResultType).toBe(type);
    expect(mocks.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'dataset.create',
        metadata: { name: 'my set', datasetId: 'id' },
      }),
    );
  });

  it('asks for a sample only when one is chosen and allowed', async () => {
    exportState.setSample(true);
    expect(exportState.sample).toBe(false);
    await exportState.saveDataset();
    expect(mocks.submitQuery.mock.calls[0][0].query).not.toHaveProperty('sample');

    mocks.canSample = true;
    await exportState.saveDataset();
    expect(mocks.submitQuery.mock.calls[1][0].query.sample).toBe(true);
    expect(exportState.request.query).not.toHaveProperty('sample');
  });

  it.each([
    ['missing', () => mocks.submitQuery.mockResolvedValue({})],
    ['failed', () => mocks.submitQuery.mockRejectedValue(new Error('unavailable'))],
  ])('gives up on a %s id after one retry, without saving a name', async (_kind, fail) => {
    fail();

    expect(await exportState.saveDataset()).toBe(false);

    expect(mocks.submitQuery).toHaveBeenCalledTimes(2);
    expect(exportState.saveFailure?.stage).toBe('submit');
    expect(exportState.datasetId).toBeUndefined();
    expect(exportState.saving).toBeUndefined();
    expect(mocks.createDatasetName).not.toHaveBeenCalled();
  });

  describe('again in the same visit', () => {
    beforeEach(async () => {
      mocks.canSample = true;
      await exportState.saveDataset();
      mocks.submitQuery.mockResolvedValue({ picsureResultId: 'variant-id' });
    });

    it('submits a new format or amount without naming the dataset again', async () => {
      exportState.setResultType('DATAFRAME_PFB');
      exportState.setSample(true);

      expect(await exportState.saveDataset()).toBe(true);

      expect(mocks.submitQuery.mock.calls[1][0].query).toMatchObject({
        expectedResultType: 'DATAFRAME_PFB',
        sample: true,
      });
      expect(mocks.createDatasetName).toHaveBeenCalledTimes(1);
      expect(exportState.datasetId).toBe('variant-id');
      expect(mocks.log).toHaveBeenLastCalledWith(
        expect.objectContaining({
          action: 'dataset.export',
          metadata: { name: 'my set', datasetId: 'variant-id' },
        }),
      );
    });

    it.each([
      [
        'cohort',
        () => exportState.setRequest(buildRequest(null, 'COUNT', (q) => ({ ...q, select: [] }))),
      ],
      ['variables', () => exportState.add(variable('\\height\\'))],
      ['name', () => exportState.setDatasetName('other set')],
    ])('names the dataset again after the %s changed', async (_kind, change) => {
      change();

      expect(await exportState.saveDataset()).toBe(true);

      expect(mocks.createDatasetName).toHaveBeenCalledTimes(2);
      expect(mocks.createDatasetName).toHaveBeenLastCalledWith(
        'variant-id',
        exportState.datasetName,
      );
    });

    it('names the same query again in a new visit', async () => {
      exportState.resetStepper();
      exportState.setRequest(
        buildRequest(null, 'COUNT', (q) => ({ ...q, select: ['\\filter\\'] })),
      );
      exportState.setDatasetName('my set');

      expect(await exportState.saveDataset()).toBe(true);

      expect(mocks.createDatasetName).toHaveBeenCalledTimes(2);
    });

    it('does not name a query again after going back to it', async () => {
      exportState.add(variable('\\height\\'));
      await exportState.saveDataset();
      exportState.remove(variable('\\height\\'));

      expect(await exportState.saveDataset()).toBe(true);

      expect(mocks.createDatasetName).toHaveBeenCalledTimes(2);
    });

    it('names the dataset when the first name was refused', async () => {
      mocks.createDatasetName.mockClear();
      mocks.createDatasetName.mockRejectedValueOnce('taken');
      exportState.resetStepper();
      exportState.setRequest(
        buildRequest(null, 'COUNT', (q) => ({ ...q, select: ['\\filter\\'] })),
      );
      exportState.setDatasetName('my set');
      expect(await exportState.saveDataset()).toBe(false);

      expect(await exportState.saveDataset()).toBe(true);

      expect(mocks.createDatasetName).toHaveBeenCalledTimes(2);
    });
  });

  it('shows the retry once the first submit fails', async () => {
    let finish: (value: { picsureResultId: string }) => void = () => {};
    mocks.submitQuery.mockRejectedValueOnce(new Error('unavailable'));
    mocks.submitQuery.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));

    const saved = exportState.saveDataset();
    expect(exportState.saving).toBe('creating');
    await vi.waitFor(() => expect(exportState.saving).toBe('retrying'));
    finish({ picsureResultId: 'id' });

    expect(await saved).toBe(true);
    expect(exportState.saving).toBeUndefined();
  });

  it('refuses an invalid name without submitting the export', async () => {
    exportState.setDatasetName('Obese adults, diabetic markers');

    expect(await exportState.saveDataset()).toBe(false);

    expect(exportState.saveFailure).toEqual({
      stage: 'name',
      error: expect.stringMatching(/^Name can only contain letters/),
    });
    expect(mocks.submitQuery).not.toHaveBeenCalled();
    expect(exportState.saving).toBeUndefined();
  });

  it('reports a name the backend refused', async () => {
    mocks.createDatasetName.mockRejectedValueOnce('Name can only contain letters');

    expect(await exportState.saveDataset()).toBe(false);

    expect(exportState.saveFailure).toEqual({
      stage: 'name',
      error: 'Name can only contain letters',
    });
  });

  it('drops a save the end of the session cut short, without submitting again', async () => {
    let abort: (error: unknown) => void = () => {};
    mocks.submitQuery.mockReturnValueOnce(new Promise((_, reject) => (abort = reject)));
    const save = exportState.saveDataset();

    endSession();
    abort(new DOMException('The operation was aborted.', 'AbortError'));

    expect(await save).toBe(false);
    expect(mocks.submitQuery).toHaveBeenCalledOnce();
    expect(exportState.saveFailure).toBeUndefined();
    expect(exportState.saving).toBeUndefined();
  });

  it('does not submit again when a token removal cuts the save short', async () => {
    let abort: (error: unknown) => void = () => {};
    mocks.submitQuery.mockReturnValueOnce(new Promise((_, reject) => (abort = reject)));
    const save = exportState.saveDataset();

    // A token removal aborts the end signal without running the onEnd listeners.
    mocks.ended.abort();
    abort(new DOMException('The operation was aborted.', 'AbortError'));

    expect(await save).toBe(false);
    expect(mocks.submitQuery).toHaveBeenCalledOnce();
    expect(exportState.saving).toBeUndefined();
  });

  it('ignores a save from a visit that was left', async () => {
    let finish: (value: { picsureResultId: string }) => void = () => {};
    mocks.submitQuery.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const oldSave = exportState.saveDataset();

    exportState.resetStepper();
    finish({ picsureResultId: 'old' });

    expect(await oldSave).toBe(false);
    expect(exportState.datasetId).toBeUndefined();
    expect(exportState.saving).toBeUndefined();
    expect(mocks.createDatasetName).not.toHaveBeenCalled();
  });
});

describe('exporting a saved dataset', () => {
  const storedQuery = createQuery({
    select: ['\\_consents\\', '\\phs1\\age\\', '\\phs1\\sex\\', '\\phs1\\age\\'],
    phenotypicClause: {
      type: 'PhenotypicFilter',
      phenotypicFilterType: 'FILTER',
      conceptPath: '\\phs1\\sex\\',
      values: ['Female'],
      not: false,
    },
    expectedResultType: 'DATAFRAME',
  });
  const savedDataset = (fields: Partial<SavedDatasetExport> = {}) =>
    makeSavedExport({
      name: 'Obese adults, diabetic markers',
      query: storedQuery,
      participants: 1861,
      ...fields,
    });

  beforeEach(() => {
    mocks.submitQuery.mockResolvedValue({ picsureResultId: 'variant-id' });
    exportState.add(variable('\\explore\\variable\\'));
  });

  it('counts the stored cohort and its columns, not the Explore cohort', () => {
    mocks.total = 5;
    mocks.countStatus = 'loading';
    exportState.openSavedDataset(savedDataset());

    expect(exportState.cohortTotal).toBe(1861);
    expect(exportState.variableCount).toBe(2);
    expect(exportState.dataPoints).toBe(3722);
    expect(exportState.sizeCheck).toBe('ok');
    expect(exportState.datasetName).toBe('Obese adults, diabetic markers');
    expect(exportState.hasName).toBe(true);
  });

  it('holds the export when the stored cohort could not be counted', () => {
    exportState.openSavedDataset(savedDataset({ participants: undefined }));

    expect(exportState.sizeCheck).toBe('unknown');
  });

  it('submits the stored query with the chosen type and amount, and saves no name', async () => {
    mocks.canSample = true;
    exportState.openSavedDataset(savedDataset());
    exportState.setResultType('DATAFRAME_PFB');
    exportState.setSample(true);

    expect(await exportState.saveDataset()).toBe(true);

    expect(mocks.submitQuery).toHaveBeenCalledWith({
      query: toQueryJson({ ...storedQuery, expectedResultType: 'DATAFRAME_PFB', sample: true }),
    });
    expect(mocks.createDatasetName).not.toHaveBeenCalled();
    expect(exportState.datasetId).toBe('variant-id');
    expect(exportState.datasetName).toBe('Obese adults, diabetic markers');
    expect(exportState.saveFailure).toBeUndefined();
    expect(exportState.variables.map((v) => v.conceptPath)).toEqual(['\\explore\\variable\\']);
  });

  it('submits again when the dataset already has the chosen variant, which may have failed', async () => {
    mocks.submitQuery.mockResolvedValue({ picsureResultId: 'csv-id' });
    exportState.openSavedDataset(savedDataset());

    expect(await exportState.saveDataset()).toBe(true);

    expect(mocks.submitQuery).toHaveBeenCalledWith({
      query: toQueryJson({ ...storedQuery, expectedResultType: 'DATAFRAME' }),
    });
    expect(exportState.datasetId).toBe('csv-id');
  });

  it('is dropped, with its stored query, when the session ends', () => {
    exportState.openSavedDataset(savedDataset());

    endSession();

    expect(exportState.savedDataset).toBeUndefined();
    expect(exportState.datasetName).toBeUndefined();
    expect(exportState.request).toEqual(buildRequest(null));
  });

  it('returns to the Explore cohort when the stepper resets', () => {
    exportState.openSavedDataset(savedDataset());
    exportState.resetStepper();

    expect(exportState.savedDataset).toBeUndefined();
    expect(exportState.cohortTotal).toBe(100);
    expect(exportState.datasetName).toBeUndefined();
  });
});

describe('the stepper progress', () => {
  it('needs a name that is not blank', () => {
    exportState.setDatasetName('   ');
    expect(exportState.hasName).toBe(false);

    exportState.setDatasetName('a');
    expect(exportState.hasName).toBe(true);
  });

  it('resets to a full data frame export', () => {
    mocks.canSample = true;
    exportState.setResultType('DATAFRAME_PFB');
    exportState.setSample(true);
    exportState.setDatasetName('name');

    exportState.resetStepper();

    expect(exportState.resultType).toBe('DATAFRAME');
    expect(exportState.sample).toBe(false);
    expect(exportState.datasetName).toBeUndefined();
  });
});

describe('waiting for the export', () => {
  beforeEach(() => exportState.setDatasetId('id'));

  it('unlocks the download once the export is ready', async () => {
    mocks.waitUntilReady.mockResolvedValueOnce({ status: 'AVAILABLE' });

    await exportState.waitForExport();

    expect(mocks.waitUntilReady).toHaveBeenCalledWith('id', expect.any(AbortSignal));
    expect(exportState.downloadLocked).toBe(false);
  });

  it('keeps the last run of the status that unlocked the download until the next export', async () => {
    const lastRun = { lastRunTrigger: 'CONSENT_CHANGE', previousRunAt: 1793750400000 } as const;
    mocks.waitUntilReady.mockResolvedValueOnce({ status: 'AVAILABLE', ...lastRun });

    await exportState.waitForExport();
    expect(exportState.lastRun).toEqual(lastRun);

    exportState.setDatasetId('next');
    expect(exportState.lastRun).toBeUndefined();
  });

  it('stops waiting once the session ends', async () => {
    mocks.waitUntilReady.mockImplementation(
      (_id: string, signal: AbortSignal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason));
          endSession();
        }),
    );

    await exportState.waitForExport();

    expect(mocks.waitUntilReady.mock.calls[0][1].aborted).toBe(true);
    expect(exportState.datasetId).toBeUndefined();
    expect(exportState.downloadLocked).toBe(true);
  });

  it('keeps the download locked when the export failed', async () => {
    mocks.waitUntilReady.mockRejectedValue(new ExportStatusError('ERROR'));

    await expect(exportState.waitForExport()).rejects.toThrow('Export failed with status: ERROR');
    expect(exportState.downloadLocked).toBe(true);
  });
});

type Finish = { resolve: (value: unknown) => void; reject: (error: unknown) => void };

describe('superseded exports', () => {
  it.each([
    ['ready', (finish: Finish) => finish.resolve({ status: 'AVAILABLE' })],
    ['failed', (finish: Finish) => finish.reject(new ExportStatusError('ERROR'))],
  ])('ignores an old export that is %s, and stops waiting for it', async (_outcome, settle) => {
    const finish = {} as Finish;
    mocks.waitUntilReady.mockReturnValueOnce(
      new Promise((resolve, reject) => Object.assign(finish, { resolve, reject })),
    );
    exportState.setDatasetId('old');
    const oldPoll = exportState.waitForExport();
    exportState.setDatasetId('new');

    expect(mocks.waitUntilReady.mock.calls[0][1].aborted).toBe(true);
    settle(finish);
    await oldPoll;
    expect(exportState.downloadLocked).toBe(true);
    expect(exportState.lastRun).toBeUndefined();
  });
  it('locks a new dataset even when the previous export was ready', () => {
    exportState.setDownloadLocked(false);
    exportState.setDatasetId('new');
    expect(exportState.downloadLocked).toBe(true);
  });
});
