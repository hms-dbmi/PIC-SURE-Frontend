import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  runCount: vi.fn(),
  getConceptSummaries: vi.fn(),
}));

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/api/picsure/query.ts', () => ({ runCount: mocks.runCount }));
vi.mock('#lib/explorer/Dictionary.ts', () => ({
  conceptLookup: {
    getConceptDetails: vi.fn(),
    getConceptSummaries: mocks.getConceptSummaries,
    getConceptTree: vi.fn(),
    bypassConceptLookup: [],
  },
}));
vi.mock('#lib/explorer/export/export.svelte.ts', () => ({
  mapSearchResultAsExport: ({ conceptPath }: { conceptPath: string }) => ({ conceptPath }),
}));
vi.mock('#lib/config/config.svelte.ts', () => ({
  config: { settings: { exportSystemFields: ['\\_consents\\'] } },
}));

import { QueryVersion } from '#lib/api/picsure/datasets.ts';
import { canExportAgain, loadSavedExport } from '#lib/explorer/export/savedDataset.ts';
import { createQuery } from '#lib/query/query.ts';
import { makeDataSet } from '../../../../tests/support/fixtures/datasets.ts';

const query = createQuery({
  select: ['\\_consents\\', '\\phs1\\age\\', '\\phs1\\age\\'],
  expectedResultType: 'DATAFRAME',
  sample: true,
});
const dataset = { ...makeDataSet({ uuid: 'dataset-uuid', name: 'Adults' }), query };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.runCount.mockResolvedValue(1861);
  mocks.getConceptSummaries.mockImplementation(
    async (conceptPaths: string[]) =>
      new Map(
        conceptPaths.map((conceptPath) => [
          conceptPath,
          {
            conceptPath,
            display: 'Age at screening',
            description: 'Age in years',
            type: 'Continuous',
          },
        ]),
      ),
  );
});

describe('canExportAgain', () => {
  it.each([
    [QueryVersion.V3, query, true],
    [QueryVersion.V2, query, false],
    [QueryVersion.UNKNOWN, null, false],
  ])('is %s with a query: %#', (sourceVersion, stored, expected) => {
    expect(canExportAgain({ ...dataset, sourceVersion, query: stored })).toBe(expected);
  });

  it('is false for a deleted dataset until it is restored', () => {
    expect(canExportAgain({ ...dataset, archived: true })).toBe(false);
  });
});

describe('loadSavedExport', () => {
  it('counts the stored cohort and lists each stored column once, less the system fields', async () => {
    const { saved, rows } = await loadSavedExport(dataset);

    expect(mocks.runCount).toHaveBeenCalledWith({
      query: expect.objectContaining({ expectedResultType: 'COUNT' }),
    });
    expect(mocks.runCount.mock.calls[0][0].query).not.toHaveProperty('sample');
    expect(saved).toEqual({
      uuid: 'dataset-uuid',
      name: 'Adults',
      query,
      participants: 1861,
    });
    expect(rows).toEqual([
      expect.objectContaining({
        variableId: '\\phs1\\age\\',
        name: 'Age at screening',
        description: 'Age in years',
        type: 'Continuous',
        ref: expect.objectContaining({ conceptPath: '\\phs1\\age\\' }),
      }),
    ]);
  });

  it('looks up the stored columns in one request', async () => {
    await loadSavedExport(dataset);

    expect(mocks.getConceptSummaries).toHaveBeenCalledOnce();
    expect(mocks.getConceptSummaries).toHaveBeenCalledWith(['\\phs1\\age\\']);
  });

  it('leaves the participants unknown when the count fails', async () => {
    mocks.runCount.mockRejectedValue(new Error('unavailable'));

    const { saved } = await loadSavedExport(dataset);

    expect(saved.participants).toBeUndefined();
  });
});
