// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/svelte';

import QuerySummary from '#lib/datasets/components/QuerySummary.svelte';
import { loadQuerySummaryData, type ConceptLookup } from '#lib/query/restore.ts';
import { QueryVersion, mapDataset } from '#lib/api/picsure/datasets.ts';
import { LogicTree } from '#lib/query/logicTree.svelte.ts';
import { createQuery } from '#lib/query/query.ts';
import type { FilterInterface, FilterGroupInterface } from '#lib/query/filter.svelte.ts';
import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';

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

const baseData = () => ({
  filterTree: Promise.resolve(makeFilterTree()),
  genomicFilters: Promise.resolve([]),
  exports: Promise.resolve([]),
  errors: Promise.resolve([]),
});

const baseProps = () => ({
  query: createQuery(),
  queryData: baseData(),
  sourceVersion: QueryVersion.V3,
});

describe('QuerySummary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows one Cohort and Variables tree in place of the Filters Applied cards', async () => {
    render(QuerySummary, baseProps());

    await screen.findByTestId('dataset-tree-container');

    expect(screen.getByRole('heading', { name: 'Cohort and Variables' })).toBeInTheDocument();
    expect(
      screen.getByText('Variables in blue are filters. Their condition is shown beside the name.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Filters Applied')).not.toBeInTheDocument();
    expect(screen.queryByText('Variables Included in Dataset')).not.toBeInTheDocument();
    expect(screen.queryByText('Restore Filters')).not.toBeInTheDocument();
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
    const lookup: ConceptLookup = {
      getConceptDetails: vi.fn().mockRejectedValue(new Error('not in the dictionary')),
      getConceptSummaries: vi.fn().mockResolvedValue(new Map()),
      getConceptTree: vi.fn(),
      bypassConceptLookup: [],
    };

    render(QuerySummary, {
      query: dataset.query,
      queryData: loadQuerySummaryData(dataset.query, lookup),
      sourceVersion: dataset.sourceVersion,
    });

    await waitFor(() => expect(screen.getAllByTestId('dataset-filter-chip')).toHaveLength(2));
    expect(screen.getByTitle('SEX from phs1, filter: Female')).toBeInTheDocument();
    expect(screen.getByTitle('AGE from phs1, filter: 40 to 65')).toBeInTheDocument();
    expect(screen.getByTestId('dataset-variable-chip')).toHaveTextContent('HEIGHT');
  });

  it('still lists the variables, with a warning, when the filters fail to load', async () => {
    const filterTree = Promise.reject(new Error('No concept paths found'));
    const errors = filterTree.then(() => []);
    errors.catch(() => undefined);
    render(QuerySummary, {
      ...baseProps(),
      queryData: {
        ...baseData(),
        filterTree,
        errors,
        exports: Promise.resolve<SearchResult[]>([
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
      },
    });

    expect(await screen.findByTestId('dataset-variable-chip')).toHaveTextContent('SEX');
    expect(
      within(screen.getByTestId('dataset-tree-container')).getByTestId('ui-error-alert'),
    ).toHaveTextContent('The filters of this dataset could not be loaded.');
  });

  it('warns about the paths whose details could not be loaded', async () => {
    render(QuerySummary, {
      ...baseProps(),
      queryData: { ...baseData(), errors: Promise.resolve(['\\phs001\\']) },
    });

    expect(await screen.findByTestId('ui-error-alert')).toHaveTextContent('\\phs001\\');
  });
});
