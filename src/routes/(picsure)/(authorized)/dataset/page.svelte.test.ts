// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';

import { goto } from '$app/navigation';

import type { DataSet } from '#lib/api/picsure/datasets.ts';
import Page from './+page.svelte';

// Reactive, so a test can change the lists under a rendered page. The mock's getters read it lazily.
const store = $state({
  load: () => Promise.resolve(),
  active: [] as DataSet[],
  archived: [] as DataSet[],
  showArchived: false,
});

vi.mock('$app/paths', () => ({
  resolve: (id: string, params: Record<string, string> = {}) =>
    id.replace(/\/\([^)]+\)/g, '').replace(/\[(\w+)\]/g, (_, key: string) => params[key]),
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/telemetry/logger.ts', () => ({ log: vi.fn(), createLog: vi.fn() }));
vi.mock('#lib/datasets/datasets.svelte.ts', () => ({
  datasets: {
    load: () => store.load(),
    toggleShowArchived: vi.fn(),
    toggleArchived: vi.fn(),
    get active() {
      return store.active;
    },
    get archived() {
      return store.archived;
    },
    get showArchived() {
      return store.showArchived;
    },
  },
}));

function dataset(overrides: Partial<DataSet>): DataSet {
  return {
    uuid: 'ds-uuid',
    user: 'user',
    name: 'Dataset',
    archived: false,
    metadata: {},
    query: null,
    sourceVersion: 'V3',
    queryId: 'query-id',
    startTime: '',
    rawStartTime: new Date(2026, 11, 7, 12).getTime(),
    status: 'AVAILABLE',
    variants: [],
    ...overrides,
  };
}

const older = dataset({
  uuid: 'older-uuid',
  name: 'Women 40 to 65',
  queryId: '896c5a30-f0d0-46ef-92b0-c1f7bd00688d',
  rawStartTime: new Date(2026, 10, 18, 12).getTime(),
});
const newer = dataset({
  uuid: 'newer-uuid',
  name: 'Obese adults',
  queryId: '1f94184c-e3d6-4a41-a232-adcc165f23d8',
  variants: [
    { queryId: 'q1', sample: false, resultType: 'DATAFRAME' },
    { queryId: 'q2', sample: true, resultType: 'DATAFRAME' },
  ],
});

async function activeTable() {
  render(Page);
  return within(await screen.findByTestId('dataset-active-table'));
}

const rowNames = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('link')[0]?.textContent);

describe('Manage Datasets rows', () => {
  beforeEach(() => {
    vi.mocked(goto).mockClear();
    store.load = () => Promise.resolve();
    store.active = [newer, older];
    store.archived = [];
    store.showArchived = false;
  });

  it('has Dataset, Formats and Actions columns', async () => {
    const table = await activeTable();

    expect(table.getAllByRole('columnheader').map((th) => th.textContent?.trim())).toEqual([
      'Dataset',
      'Formats',
      'Actions',
    ]);
  });

  it('shows the name as a link, the saved date and the Dataset ID', async () => {
    const table = await activeTable();
    const row = within(table.getAllByRole('row')[1]);

    expect(row.getByRole('link', { name: 'Obese adults' })).toHaveAttribute(
      'href',
      '/dataset/newer-uuid',
    );
    expect(row.getByText('Saved 7 Dec 2026')).toBeInTheDocument();
    expect(row.getByText('Dataset ID')).toBeInTheDocument();
    expect(row.getByText(newer.queryId)).toBeInTheDocument();
    expect(row.getByTestId(`dataset-query-copy-${newer.queryId}-trigger`)).toBeInTheDocument();
  });

  it('lists the exported formats, or says none were exported', async () => {
    const table = await activeTable();
    const [, newerRow, olderRow] = table.getAllByRole('row');

    expect(
      within(newerRow)
        .getAllByRole('listitem')
        .map((chip) => chip.textContent),
    ).toEqual(['Data frame (CSV)', 'Sample · Data frame (CSV)']);
    expect(within(olderRow).getByText('Not exported yet')).toBeInTheDocument();
  });

  it('opens the dataset page from the Open pill', async () => {
    const table = await activeTable();

    expect(table.getByTestId('dataset-action-open-older-uuid')).toHaveAttribute(
      'href',
      '/dataset/older-uuid',
    );
    expect(table.getByTestId('dataset-action-archive-older-uuid')).toBeInTheDocument();
  });

  it('leaves navigation to the links instead of also opening the row', async () => {
    const table = await activeTable();
    const link = table.getByRole('link', { name: 'Obese adults' });
    link.addEventListener('click', (event) => event.preventDefault());

    await fireEvent.click(link);
    await fireEvent.click(table.getByTestId('dataset-action-open-newer-uuid'));
    expect(goto).not.toHaveBeenCalled();

    await fireEvent.click(table.getByText('Saved 7 Dec 2026'));
    expect(goto).toHaveBeenCalledWith('/dataset/newer-uuid');
  });

  it('sorts by the saved date from the Dataset header', async () => {
    const table = await activeTable();
    const sort = table.getByRole('button', { name: 'Dataset' });

    await fireEvent.click(sort);
    await waitFor(() => expect(rowNames()).toEqual(['Women 40 to 65', 'Obese adults']));
    await fireEvent.click(sort);
    await waitFor(() => expect(rowNames()).toEqual(['Obese adults', 'Women 40 to 65']));
  });

  it('searches by name and by Dataset ID', async () => {
    await activeTable();
    const search = screen.getByLabelText('Search table');

    await fireEvent.input(search, { target: { value: 'women' } });
    await waitFor(() => expect(rowNames()).toEqual(['Women 40 to 65']));
    await fireEvent.input(search, { target: { value: '1f94184c' } });
    await waitFor(() => expect(rowNames()).toEqual(['Obese adults']));
  });

  it('offers Restore instead of Open and Delete on deleted datasets', async () => {
    store.showArchived = true;
    store.archived = [dataset({ uuid: 'gone-uuid', name: 'Asthma', archived: true })];
    render(Page);
    const table = within(await screen.findByTestId('dataset-archived-table'));

    expect(table.getByRole('link', { name: 'Asthma' })).toHaveAttribute(
      'href',
      '/dataset/gone-uuid',
    );
    expect(table.getByTestId('dataset-action-restore-gone-uuid')).toBeInTheDocument();
    expect(table.queryByTestId('dataset-action-open-gone-uuid')).not.toBeInTheDocument();
    expect(table.queryByTestId('dataset-action-archive-gone-uuid')).not.toBeInTheDocument();
  });
});

describe('Manage Datasets first visit', () => {
  const firstVisit = 'You have not saved a dataset yet.';

  beforeEach(() => {
    store.load = () => Promise.resolve();
    store.active = [];
    store.archived = [];
    store.showArchived = false;
  });

  it('replaces the empty table with a pointer to Explore', async () => {
    render(Page);

    expect(await screen.findByText(firstVisit)).toBeInTheDocument();
    expect(
      screen.getByText(
        'Build a cohort in Explore, then choose Prepare for Analysis. You name the dataset as part of the export.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to Explore' })).toHaveAttribute(
      'href',
      '/explorer',
    );
    expect(screen.queryByTestId('dataset-active-table')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dataset-toggle-archive')).not.toBeInTheDocument();
  });

  it('keeps a left-over deleted-datasets view closed when there is nothing to show', async () => {
    store.showArchived = true;
    render(Page);

    expect(await screen.findByText(firstVisit)).toBeInTheDocument();
    expect(screen.queryByTestId('dataset-archived-table')).not.toBeInTheDocument();
  });

  it('says there are no active datasets, not the first-visit copy, when all are deleted', async () => {
    store.archived = [dataset({ uuid: 'gone-uuid', name: 'Asthma', archived: true })];
    render(Page);

    expect(await screen.findByText('No active datasets.')).toBeInTheDocument();
    expect(screen.queryByText(firstVisit)).not.toBeInTheDocument();
    expect(screen.getByTestId('dataset-toggle-archive')).toHaveTextContent('Show deleted datasets');
  });

  it('shows the deleted datasets table below it when toggled on', async () => {
    store.archived = [dataset({ uuid: 'gone-uuid', name: 'Asthma', archived: true })];
    store.showArchived = true;
    render(Page);

    expect(await screen.findByText('No active datasets.')).toBeInTheDocument();
    const table = within(screen.getByTestId('dataset-archived-table'));
    expect(table.getByRole('link', { name: 'Asthma' })).toBeInTheDocument();
  });

  it('moves focus to the heading when the last active dataset is deleted', async () => {
    const asthma = dataset({ uuid: 'asthma-uuid', name: 'Asthma' });
    store.active = [asthma];
    render(Page);
    const remove = await screen.findByTestId('dataset-action-archive-asthma-uuid');
    remove.focus();

    store.active = [];
    store.archived = [{ ...asthma, archived: true }];

    expect(await screen.findByText('No active datasets.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Active Datasets' })).toHaveFocus();
  });

  it('leaves focus alone when the page opens with no active datasets', async () => {
    store.archived = [dataset({ uuid: 'gone-uuid', name: 'Asthma', archived: true })];
    render(Page);

    expect(await screen.findByRole('heading', { name: 'Active Datasets' })).not.toHaveFocus();
  });

  it('waits for the datasets to load', async () => {
    store.load = () => new Promise(() => {});
    render(Page);

    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText(firstVisit)).not.toBeInTheDocument();
  });

  it('shows the error instead when loading fails', async () => {
    store.load = () => Promise.reject(new Error('API down'));
    render(Page);

    expect(await screen.findByTestId('ui-error-alert')).toBeInTheDocument();
    expect(screen.queryByText(firstVisit)).not.toBeInTheDocument();
  });
});
