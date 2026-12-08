// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({ get: vi.fn(), loadQuerySummaryData: vi.fn() }));

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('$app/state', () => ({
  page: { params: { uuid: 'ds-uuid' }, url: new URL('http://localhost/dataset/ds-uuid') },
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/datasets/datasets.svelte.ts', () => ({ datasets: { get: mocks.get } }));
vi.mock('#lib/query/restore.ts', () => ({ loadQuerySummaryData: mocks.loadQuerySummaryData }));
vi.mock(
  '#lib/datasets/components/QuerySummary.svelte',
  () => import('../../../../../../tests/support/fixtures/StubComponent.svelte'),
);

import Page from './+page.svelte';
import { QueryVersion, type DataSet } from '#lib/api/picsure/datasets.ts';
import { conceptLookup } from '#lib/explorer/index.ts';
import { createQuery, type Query } from '#lib/query/query.ts';

function dataset(fields: Partial<DataSet>): DataSet {
  return {
    sourceVersion: QueryVersion.V3,
    uuid: 'ds-uuid',
    user: 'me',
    name: 'saved cohort',
    archived: false,
    metadata: {},
    query: createQuery(),
    queryId: 'query-id',
    startTime: '',
    rawStartTime: 0,
    status: 'AVAILABLE',
    variants: [],
    ...fields,
  };
}

function show(fields: Partial<DataSet> = {}) {
  mocks.get.mockResolvedValue(dataset(fields));
  mocks.loadQuerySummaryData.mockReturnValue({
    filterTree: new Promise(() => {}),
    genomicFilters: Promise.resolve([]),
    exports: Promise.resolve([]),
    errors: Promise.resolve([]),
  });
  render(Page);
}

const summaryHeader = async () =>
  (await screen.findByRole('heading', { name: 'Dataset ID Summary' })).parentElement!;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('puts Export and Restore Filters beside the Dataset ID Summary heading', async () => {
  const query: Query = createQuery({ select: ['\\height\\'] });
  show({ query });

  const header = await summaryHeader();
  expect(within(header).getByTestId('dataset-export')).toHaveAttribute(
    'href',
    '/explorer/export?dataset=ds-uuid',
  );
  expect(await within(header).findByTestId('dataset-restore-filters-trigger')).toBeEnabled();
  expect(mocks.loadQuerySummaryData).toHaveBeenCalledWith(query, conceptLookup);
  expect(screen.getByTestId('stub-component')).toBeInTheDocument();
});

it('offers no Export on a deleted dataset, which must be restored first', async () => {
  show({ archived: true });

  const header = await summaryHeader();
  expect(await within(header).findByTestId('dataset-restore-filters-trigger')).toBeEnabled();
  expect(within(header).queryByTestId('dataset-export')).toBeNull();
});

it('offers no Export for a V2 query, which would not resubmit unchanged', async () => {
  show({ sourceVersion: QueryVersion.V2 });

  const header = await summaryHeader();
  expect(await within(header).findByTestId('dataset-restore-popover-trigger')).toBeInTheDocument();
  expect(within(header).queryByTestId('dataset-export')).toBeNull();
});

it('offers neither action, and flags the query, when the dataset has none', async () => {
  show({ query: null });

  const header = await summaryHeader();
  expect(within(header).queryByTestId('dataset-export')).toBeNull();
  expect(within(header).queryByText('Restore Filters')).toBeNull();
  expect(screen.getByText('Invalid query object.')).toBeInTheDocument();
  expect(mocks.loadQuerySummaryData).not.toHaveBeenCalled();
});
