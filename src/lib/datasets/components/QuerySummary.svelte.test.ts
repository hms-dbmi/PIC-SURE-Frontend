// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { goto } from '$app/navigation';
import { toaster } from '#lib/ui/toaster.ts';

import QuerySummary from '#lib/datasets/components/QuerySummary.svelte';
import { loadQuerySummaryData } from '#lib/query/restore.ts';
import { QueryVersion, mapDataset } from '#lib/api/picsure/datasets.ts';
import { LogicTree } from '#lib/query/logicTree.svelte.ts';
import { createQuery } from '#lib/query/query.ts';
import {
  createCategoricalFilter,
  createFilterGroup,
  type Filter,
  type FilterInterface,
  type FilterGroupInterface,
} from '#lib/query/filter.svelte.ts';
import { filterState, unconsentedFilters } from '#lib/query/filters.svelte.ts';
import { exportState } from '#lib/explorer/index.ts';
import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';

const mockBypassPath = 'some_path';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/ui/toaster.ts', () => ({ toaster: { success: vi.fn(), error: vi.fn() } }));
const mockConfig = vi.hoisted(() => ({
  features: { restoreV2queries: false },
  settings: { dataset: { bypassConceptLookup: ['\\some_path\\'] } },
}));
vi.mock('#lib/config/config.svelte.ts', () => ({ config: mockConfig }));

vi.mock('#lib/query/filters.svelte.ts', () => ({
  filterState: { all: [], restore: vi.fn() },
  unconsentedFilters: vi.fn(),
}));

const mockSession = vi.hoisted(() => ({ ensureConsentsLoaded: vi.fn() }));
vi.mock('#lib/auth/session.svelte.ts', () => ({ session: mockSession }));

const mockConceptPath = vi.hoisted(() => vi.fn());
vi.mock('#lib/explorer/index.ts', () => ({
  getConceptDetails: mockConceptPath,
  ENSURE_MAX_DEPTH: 100,
  exportState: { replace: vi.fn() },
  mapSearchResultAsExport: vi.fn((searchResult) => ({ conceptPath: searchResult?.conceptPath })),
}));

const mockConceptTree = vi.hoisted(() => vi.fn());
vi.mock('#lib/api/picsure/dictionary.ts', () => ({ getConceptTree: mockConceptTree }));

vi.mock('#lib/query/restore.ts', () => ({
  loadQuerySummaryData: vi.fn(),
  pathToSearchResult: vi.fn(),
  estimateQuery: vi.fn().mockReturnValue({ filters: 3, exports: 3 }),
}));

const mockLoadQuerySummaryData = vi.mocked(loadQuerySummaryData);

// Minimal filterTree shape that satisfies CohortTree's property accesses
function makeFilterTree() {
  return {
    root: {
      filterType: 'FilterGroup',
      displayType: 'group',
      variableName: 'none',
      dataset: '',
      allowFiltering: true,
      children: [] as FilterInterface[],
      operator: 'AND',
    } as FilterGroupInterface,
  } as unknown as LogicTree<FilterInterface>;
}

const baseData = {
  filterTree: Promise.resolve(makeFilterTree()),
  genomicFilters: Promise.resolve([]),
  exports: Promise.resolve([]),
  errors: Promise.resolve([]),
};

const baseProps = { query: createQuery(), sourceVersion: QueryVersion.V3 };

async function confirmRestore() {
  await fireEvent.click(await screen.findByTestId('dataset-restore-filters-trigger'));
  await fireEvent.click(
    within(screen.getByTestId('dataset-restore-filters')).getByRole('button', {
      name: 'Restore Filters',
    }),
  );
}

describe('QuerySummary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfig.features.restoreV2queries = false;
    vi.mocked(goto).mockResolvedValue();
    mockSession.ensureConsentsLoaded.mockResolvedValue({});
    vi.mocked(unconsentedFilters).mockReturnValue([]);
  });

  it('shows the enabled Restore Filters button when there are no errors', async () => {
    mockLoadQuerySummaryData.mockReturnValue(baseData);
    render(QuerySummary, baseProps);

    // Wait for the {#await} block to resolve
    await screen.findByTestId('dataset-tree-container');

    expect(screen.getByTestId('dataset-restore-filters-trigger')).toBeEnabled();
    expect(screen.queryByTestId('ui-error-alert')).not.toBeInTheDocument();
  });

  it('shows one Cohort and Variables tree in place of the Filters Applied cards', async () => {
    mockLoadQuerySummaryData.mockReturnValue(baseData);
    render(QuerySummary, baseProps);

    await screen.findByTestId('dataset-tree-container');

    expect(screen.getByRole('heading', { name: 'Cohort and Variables' })).toBeInTheDocument();
    expect(
      screen.getByText('Variables in blue are filters. Their condition is shown beside the name.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Filters Applied')).not.toBeInTheDocument();
    expect(screen.queryByText('Variables Included in Dataset')).not.toBeInTheDocument();
  });

  it('shows the filters and variables of a dataset saved as a V2 query', async () => {
    const dataset = mapDataset({
      uuid: 'dataset-uuid',
      query: {
        uuid: 'query-uuid',
        query: JSON.stringify({
          query: {
            categoryFilters: { '\\phs1\\demo\\SEX\\': ['Female'] },
            numericFilters: { '\\phs1\\demo\\AGE\\': { min: '40', max: '65' } },
            requiredFields: [],
            anyRecordOf: [],
            anyRecordOfMulti: [],
            fields: ['\\phs1\\demo\\HEIGHT\\'],
            crossCountFields: [],
            variantInfoFilters: [],
            expectedResultType: 'DATAFRAME',
          },
        }),
      },
    });
    expect(dataset.sourceVersion).toBe(QueryVersion.V2);
    if (!dataset.query) throw new Error('the V2 query did not convert');
    mockConceptPath.mockRejectedValue(new Error('not in the dictionary'));
    const actual =
      await vi.importActual<typeof import('#lib/query/restore.ts')>('#lib/query/restore.ts');
    mockLoadQuerySummaryData.mockImplementation(actual.loadQuerySummaryData);

    render(QuerySummary, { query: dataset.query, sourceVersion: dataset.sourceVersion });

    await waitFor(() => expect(screen.getAllByTestId('dataset-filter-chip')).toHaveLength(2));
    expect(screen.getByTitle('SEX from phs1, filter: Female')).toBeInTheDocument();
    expect(screen.getByTitle('AGE from phs1, filter: 40 to 65')).toBeInTheDocument();
    expect(screen.getByTestId('dataset-variable-chip')).toHaveTextContent('HEIGHT');
  });

  it('still lists the variables, with a warning, when the filters fail to load', async () => {
    const filterTree = Promise.reject(new Error('No concept paths found'));
    filterTree.catch(() => undefined);
    mockLoadQuerySummaryData.mockReturnValue({
      ...baseData,
      filterTree,
      exports: Promise.resolve([
        {
          conceptPath: '\\phs1\\demo\\SEX\\',
          dataset: 'phs1',
          name: 'SEX',
          display: 'SEX',
          studyAcronym: '',
          description: '',
          allowFiltering: true,
          type: 'Categorical',
        },
      ]),
    });
    render(QuerySummary, baseProps);

    expect(await screen.findByTestId('dataset-variable-chip')).toHaveTextContent('SEX');
    expect(
      within(screen.getByTestId('dataset-tree-container')).getByTestId('ui-error-alert'),
    ).toHaveTextContent('The filters of this dataset could not be loaded.');
  });

  it('shows the restored toast only once the explorer is reached', async () => {
    let arrive!: () => void;
    vi.mocked(goto).mockReturnValue(new Promise<void>((resolve) => (arrive = resolve)));
    mockLoadQuerySummaryData.mockReturnValue(baseData);
    render(QuerySummary, { ...baseProps, name: 'cohort' });

    await confirmRestore();
    await waitFor(() => expect(goto).toHaveBeenCalled());
    expect(toaster.success).not.toHaveBeenCalled();

    arrive();
    await waitFor(() =>
      expect(toaster.success).toHaveBeenCalledWith({
        description: 'Filters restored for cohort dataset.',
      }),
    );
  });

  describe('restoring filters the user may lack consent for', () => {
    const filterOn = (dataset: string, name: string) =>
      createCategoricalFilter(
        {
          conceptPath: `\\${dataset}\\${name}\\`,
          dataset,
          name,
          display: name,
          allowFiltering: true,
        } as SearchResult,
        ['value'],
      );

    // The consent rule itself is covered in filters.svelte.test.ts; here the 'denied' study stands
    // in for whatever the user lacks consent for.
    function savedQueryWithDeniedFilter() {
      const tree = new LogicTree<FilterInterface>(createFilterGroup);
      tree.add(filterOn('allowed', 'age'), filterOn('denied', 'sex'));
      vi.mocked(unconsentedFilters).mockImplementation((candidate) =>
        (candidate.leafNodes as Filter[]).filter((filter) => filter.dataset === 'denied'),
      );
      mockLoadQuerySummaryData.mockReturnValue({ ...baseData, filterTree: Promise.resolve(tree) });
      return tree;
    }

    function consentsStillLoading() {
      let arrive!: (consents: object) => void;
      mockSession.ensureConsentsLoaded.mockReturnValue(
        new Promise((resolve) => (arrive = resolve)),
      );
      return (consents: object) => arrive(consents);
    }

    const settle = () => new Promise((resolve) => setTimeout(resolve));

    it('asks before replacing the active query and names the filters', async () => {
      savedQueryWithDeniedFilter();
      render(QuerySummary, baseProps);

      await confirmRestore();

      const prompt = await screen.findByTestId('dataset-restore-unconsented');
      expect(prompt).toHaveTextContent('sex');
      expect(prompt).not.toHaveTextContent('age');
      expect(filterState.restore).not.toHaveBeenCalled();
      expect(exportState.replace).not.toHaveBeenCalled();
      expect(goto).not.toHaveBeenCalled();
      expect(toaster.success).not.toHaveBeenCalled();
    });

    it('leaves the active query alone when the user cancels', async () => {
      savedQueryWithDeniedFilter();
      render(QuerySummary, baseProps);
      await confirmRestore();

      const prompt = await screen.findByTestId('dataset-restore-unconsented');
      await fireEvent.click(within(prompt).getByRole('button', { name: 'Cancel' }));
      await settle();

      expect(filterState.restore).not.toHaveBeenCalled();
      expect(exportState.replace).not.toHaveBeenCalled();
      expect(goto).not.toHaveBeenCalled();
    });

    it('restores the rest when the user goes on without them', async () => {
      const saved = savedQueryWithDeniedFilter();
      render(QuerySummary, baseProps);
      await confirmRestore();

      const prompt = await screen.findByTestId('dataset-restore-unconsented');
      await fireEvent.click(within(prompt).getByRole('button', { name: 'Restore Without Them' }));

      await waitFor(() => expect(toaster.success).toHaveBeenCalled());
      const [restored] = vi.mocked(filterState.restore).mock.calls[0];
      expect((restored.leafNodes as Filter[]).map((filter) => filter.dataset)).toEqual(['allowed']);
      expect(exportState.replace).toHaveBeenCalledOnce();
      expect(goto).toHaveBeenCalledOnce();
      // The page still shows the dataset as it was saved
      expect(saved.leafNodes).toHaveLength(2);
    });

    it('waits for consents that are still loading, and says so', async () => {
      savedQueryWithDeniedFilter();
      const arrive = consentsStillLoading();
      render(QuerySummary, baseProps);

      await confirmRestore();
      await settle();
      const trigger = screen.getByTestId('dataset-restore-filters-trigger');
      expect(trigger).toBeDisabled();
      expect(trigger).toHaveTextContent('Restoring…');
      expect(filterState.restore).not.toHaveBeenCalled();
      expect(goto).not.toHaveBeenCalled();

      arrive({});
      expect(await screen.findByTestId('dataset-restore-unconsented')).toBeVisible();
      expect(trigger).toBeEnabled();
      expect(filterState.restore).not.toHaveBeenCalled();
    });

    it('drops a restore when the user leaves the page before consents arrive', async () => {
      mockLoadQuerySummaryData.mockReturnValue(baseData);
      const arrive = consentsStillLoading();
      const { unmount } = render(QuerySummary, baseProps);
      await confirmRestore();

      unmount();
      arrive({});
      await settle();

      expect(filterState.restore).not.toHaveBeenCalled();
      expect(exportState.replace).not.toHaveBeenCalled();
      expect(goto).not.toHaveBeenCalled();
    });

    it("restores nothing when the user's access could not be loaded", async () => {
      mockSession.ensureConsentsLoaded.mockResolvedValue(undefined);
      mockLoadQuerySummaryData.mockReturnValue(baseData);
      render(QuerySummary, baseProps);

      await confirmRestore();
      await settle();

      expect(filterState.restore).not.toHaveBeenCalled();
      expect(exportState.replace).not.toHaveBeenCalled();
      expect(goto).not.toHaveBeenCalled();
    });
  });

  it('passes a V3 summary through to loadQuerySummaryData without filtering system fields', async () => {
    const query = createQuery({
      select: ['\\dataset\\age\\', '\\_consents\\'],
      authorizationFilters: [],
      phenotypicClause: null,
      genomicFilters: [],
      expectedResultType: 'COUNT',
      picsureId: null,
      id: null,
    });
    mockLoadQuerySummaryData.mockReturnValue(baseData);

    render(QuerySummary, { query, sourceVersion: QueryVersion.V3 });
    await screen.findByTestId('dataset-tree-container');

    expect(mockLoadQuerySummaryData).toHaveBeenCalledWith(
      expect.objectContaining({ select: ['\\dataset\\age\\', '\\_consents\\'] }),
      expect.anything(),
    );
    expect(query.select).toEqual(['\\dataset\\age\\', '\\_consents\\']);
  });

  it('passes a V3 summary through to loadQuerySummaryData not reaching out to bypassed fields', async () => {
    const select = ['\\dataset\\age\\', '\\_consents\\', `\\${mockBypassPath}\\`];
    const query = createQuery({
      select,
      authorizationFilters: [],
      phenotypicClause: null,
      genomicFilters: [],
      expectedResultType: 'COUNT',
      picsureId: null,
      id: null,
    });
    const actual =
      await vi.importActual<typeof import('#lib/query/restore.ts')>('#lib/query/restore.ts');
    mockLoadQuerySummaryData.mockImplementation(actual.loadQuerySummaryData);

    render(QuerySummary, { query, sourceVersion: QueryVersion.V3 });
    await screen.findByTestId('dataset-tree-container');

    expect(mockConceptPath).toHaveBeenCalledWith(select[0], 'dataset');
    expect(mockConceptPath).toHaveBeenCalledWith(select[1], '_consents');
    expect(mockConceptPath).not.toHaveBeenCalledWith(select[2], mockBypassPath);
  });

  it('restores an any-record-of filter from its full concept tree', async () => {
    const conceptPath = '\\dataset\\visits\\';
    const child = { conceptPath: `${conceptPath}first\\`, dataset: 'dataset', children: [] };
    mockConceptTree.mockResolvedValue({ conceptPath, dataset: 'dataset', children: [child] });
    const query = createQuery({
      phenotypicClause: {
        type: 'PhenotypicFilter',
        phenotypicFilterType: 'ANY_RECORD_OF',
        conceptPath,
        not: false,
      },
    });
    const actual =
      await vi.importActual<typeof import('#lib/query/restore.ts')>('#lib/query/restore.ts');
    mockLoadQuerySummaryData.mockImplementation(actual.loadQuerySummaryData);

    render(QuerySummary, { query, sourceVersion: QueryVersion.V3 });
    await screen.findByTestId('dataset-tree-container');

    expect(mockConceptTree).toHaveBeenCalledWith('dataset', 100, conceptPath);
  });

  it('disables the Restore Filters button and shows an error alert when data.errors is non-empty', async () => {
    mockLoadQuerySummaryData.mockReturnValue({
      ...baseData,
      errors: Promise.resolve(['\\phs001\\']),
    });
    render(QuerySummary, baseProps);

    await screen.findByTestId('dataset-tree-container');

    // Dialog trigger is replaced by the disabled Popover button
    expect(screen.queryByTestId('dataset-restore-filters-trigger')).not.toBeInTheDocument();
    expect(screen.getByTestId('dataset-restore-popover-trigger')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByTestId('ui-error-alert')).toBeInTheDocument();
    expect(screen.getByTestId('ui-error-alert')).toHaveTextContent('\\phs001\\');
  });

  it('keeps restoring a saved V2 query disabled when the compatibility flag is off', async () => {
    mockLoadQuerySummaryData.mockReturnValue(baseData);
    render(QuerySummary, { query: createQuery(), sourceVersion: QueryVersion.V2 });

    await screen.findByTestId('dataset-tree-container');

    expect(screen.queryByTestId('dataset-restore-filters-trigger')).not.toBeInTheDocument();
    expect(screen.getByTestId('dataset-restore-popover-trigger')).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('enables restoring a saved V2 query when the compatibility flag is on', async () => {
    mockConfig.features.restoreV2queries = true;
    mockLoadQuerySummaryData.mockReturnValue(baseData);
    render(QuerySummary, { query: createQuery(), sourceVersion: QueryVersion.V2 });

    await screen.findByTestId('dataset-tree-container');

    expect(screen.getByTestId('dataset-restore-filters-trigger')).toBeEnabled();
  });

  it('hides the Restore Filters button for V2 queries when restoreV2queries is false', async () => {
    mockConfig.features.restoreV2queries = false;
    mockLoadQuerySummaryData.mockReturnValue(baseData);
    render(QuerySummary, { query: createQuery(), sourceVersion: QueryVersion.V2 });

    await screen.findByTestId('dataset-tree-container');

    expect(screen.queryByTestId('dataset-restore-filters-trigger')).not.toBeInTheDocument();
    const popover = screen.getByTestId('dataset-restore-popover-trigger');
    expect(popover).toHaveAttribute('aria-disabled', 'true');
    expect(popover).toHaveTextContent('Restore Filters');
  });

  it('shows the enabled Restore Filters button for V2 queries when restoreV2queries is true', async () => {
    mockConfig.features.restoreV2queries = true;
    mockLoadQuerySummaryData.mockReturnValue(baseData);
    render(QuerySummary, { query: createQuery(), sourceVersion: QueryVersion.V2 });

    await screen.findByTestId('dataset-tree-container');

    expect(screen.getByTestId('dataset-restore-filters-trigger')).toBeEnabled();
    expect(screen.queryByTestId('dataset-restore-popover-trigger')).not.toBeInTheDocument();
  });
});
