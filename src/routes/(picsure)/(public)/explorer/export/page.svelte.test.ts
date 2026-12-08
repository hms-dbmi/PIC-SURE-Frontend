// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
  url: new URL('http://localhost/explorer/export?dataset=ds-uuid'),
  getDataset: vi.fn(),
  loadSavedExport: vi.fn(),
  goto: vi.fn(),
  stepper: vi.fn(),
}));

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('$app/state', () => ({
  page: {
    get url() {
      return mocks.url;
    },
  },
}));
vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('#lib/api/picsure/datasets.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/api/picsure/datasets.ts')>()),
  getDataset: mocks.getDataset,
}));
vi.mock('#lib/explorer/export/savedDataset.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/explorer/export/savedDataset.ts')>()),
  loadSavedExport: mocks.loadSavedExport,
}));
// Records what the page hands the stepper.
vi.mock('#lib/explorer/export/ExportStepper.svelte', () => ({
  default: (_anchor: unknown, props: { saved?: unknown; rows?: { variableId: string }[] }) =>
    mocks.stepper({ saved: props.saved, rows: props.rows?.map((row) => row.variableId) }),
}));

import Page from './+page.svelte';
import { QueryVersion, type DataSet } from '#lib/api/picsure/datasets.ts';
import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';
import { session } from '#lib/auth/session.svelte.ts';
import { config } from '#lib/config/config.svelte.ts';
import { exportState, mapSearchResultAsExport } from '#lib/explorer/export/export.svelte.ts';
import { makeDataSet, makeSavedExport } from '../../../../../../tests/support/fixtures/datasets.ts';

session.setToken('a-token');

const jwt = (sub: string) => `header.${btoa(JSON.stringify({ sub }))}.signature`;

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  mocks.url = new URL('http://localhost/explorer/export?dataset=ds-uuid');
  config.settings.exportSystemFields = [];
});

it("loads the URL's dataset into the stepper, with a way back to it", async () => {
  mocks.url = new URL('http://localhost/explorer/export?dataset=a%2Fb');
  const saved = makeDataSet({ uuid: 'a/b' });
  mocks.getDataset.mockResolvedValue(saved);
  config.settings.exportSystemFields = ['\\_Topmed Study Accession with Subject ID\\'];
  const savedExport = makeSavedExport({ uuid: 'a/b', participants: 10 });
  mocks.loadSavedExport.mockResolvedValue({
    saved: savedExport,
    rows: [{ selected: true, variableId: '\\height\\', name: 'height' }],
  });
  render(Page);

  await vi.waitFor(() =>
    expect(mocks.stepper).toHaveBeenCalledExactlyOnceWith({
      saved: savedExport,
      rows: ['\\_Patient ID\\', '\\_Topmed Study Accession with Subject ID\\', '\\height\\'],
    }),
  );
  expect(mocks.getDataset).toHaveBeenCalledExactlyOnceWith('a%2Fb', expect.any(AbortSignal));
  expect(mocks.loadSavedExport).toHaveBeenCalledExactlyOnceWith(saved);

  await fireEvent.click(screen.getByRole('button', { name: 'Back to Dataset' }));
  expect(mocks.goto).toHaveBeenCalledExactlyOnceWith('/dataset/a%2Fb');
});

it('loads the dataset once the session signs in, as after a sign-in in another tab', async () => {
  session.setToken('');
  try {
    mocks.getDataset.mockResolvedValue(makeDataSet());
    mocks.loadSavedExport.mockResolvedValue({ saved: {}, rows: [] });
    render(Page);
    expect(screen.getByText(/You are not logged in/)).toBeInTheDocument();
    expect(mocks.getDataset).not.toHaveBeenCalled();

    session.setToken('a-token');

    await vi.waitFor(() => expect(mocks.stepper).toHaveBeenCalledOnce());
    expect(mocks.getDataset).toHaveBeenCalledExactlyOnceWith('ds-uuid', expect.any(AbortSignal));
  } finally {
    session.setToken('a-token');
  }
});

it('sends Go to Login back to this export', async () => {
  session.setToken('');
  try {
    render(Page);

    await fireEvent.click(screen.getByRole('button', { name: 'Go to Login' }));

    expect(mocks.goto).toHaveBeenCalledExactlyOnceWith(
      '/login?redirectTo=%2Fexplorer%2Fexport%3Fdataset%3Dds-uuid',
    );
  } finally {
    session.setToken('a-token');
  }
});

it('loads the dataset again for whoever signs in after a sign-out', async () => {
  mocks.getDataset.mockResolvedValueOnce(makeDataSet({ name: 'first user' }));
  mocks.getDataset.mockResolvedValueOnce(makeDataSet({ name: 'second user' }));
  mocks.loadSavedExport.mockImplementation(async (ds: DataSet) => ({ saved: ds.name, rows: [] }));
  try {
    render(Page);
    await vi.waitFor(() =>
      expect(mocks.stepper).toHaveBeenLastCalledWith(
        expect.objectContaining({ saved: 'first user' }),
      ),
    );

    session.setToken('');
    expect(await screen.findByText(/You are not logged in/)).toBeInTheDocument();
    session.setToken('b-token');

    await vi.waitFor(() =>
      expect(mocks.stepper).toHaveBeenLastCalledWith(
        expect.objectContaining({ saved: 'second user' }),
      ),
    );
    expect(mocks.getDataset).toHaveBeenCalledTimes(2);
  } finally {
    session.setToken('a-token');
  }
});

it('loads the dataset again for another user who signs in over the first', async () => {
  session.setToken(jwt('first'));
  mocks.getDataset.mockResolvedValueOnce(makeDataSet({ name: 'first user' }));
  mocks.getDataset.mockResolvedValueOnce(makeDataSet({ name: 'second user' }));
  mocks.loadSavedExport.mockImplementation(async (ds: DataSet) => ({ saved: ds.name, rows: [] }));
  try {
    render(Page);
    await vi.waitFor(() =>
      expect(mocks.stepper).toHaveBeenLastCalledWith(
        expect.objectContaining({ saved: 'first user' }),
      ),
    );

    session.setToken(jwt('second'));

    await vi.waitFor(() =>
      expect(mocks.stepper).toHaveBeenLastCalledWith(
        expect.objectContaining({ saved: 'second user' }),
      ),
    );
    expect(mocks.getDataset).toHaveBeenCalledTimes(2);
  } finally {
    cleanup();
    session.setToken('a-token');
  }
});

it('restarts an Explore export for another user who signs in over the first', async () => {
  mocks.url = new URL('http://localhost/explorer/export');
  exportState.add(mapSearchResultAsExport({ conceptPath: '\\age\\' } as SearchResult));
  session.setToken(jwt('first'));
  try {
    render(Page);
    expect(mocks.stepper).toHaveBeenCalledOnce();

    session.setToken(jwt('second'));

    await vi.waitFor(() => expect(mocks.stepper).toHaveBeenCalledTimes(2));
  } finally {
    cleanup();
    exportState.clear();
    session.setToken('a-token');
  }
});

it.each([
  ['a V2 dataset', { sourceVersion: QueryVersion.V2 }, 'This dataset cannot be exported again.'],
  [
    'a deleted dataset',
    { archived: true },
    'This dataset is deleted. Restore it from Manage Datasets to export it again.',
  ],
])('says why %s cannot be exported again, instead of the stepper', async (_, fields, reason) => {
  mocks.getDataset.mockResolvedValue(makeDataSet(fields));
  render(Page);

  expect(await screen.findByText(reason)).toBeInTheDocument();
  expect(screen.getByText('Export unavailable')).toBeInTheDocument();
  expect(mocks.loadSavedExport).not.toHaveBeenCalled();
  expect(mocks.stepper).not.toHaveBeenCalled();
});

it("stops loading the first user's dataset when the session ends before it arrives", async () => {
  let resolveDataset: (dataset: DataSet) => void = () => {};
  mocks.getDataset.mockReturnValueOnce(new Promise((resolve) => (resolveDataset = resolve)));
  mocks.getDataset.mockResolvedValueOnce(makeDataSet({ name: 'second user' }));
  mocks.loadSavedExport.mockImplementation(async (ds: DataSet) => ({ saved: ds.name, rows: [] }));
  try {
    render(Page);
    await vi.waitFor(() => expect(mocks.getDataset).toHaveBeenCalledOnce());
    const firstSignal: AbortSignal | undefined = mocks.getDataset.mock.calls[0][1];

    session.setToken(jwt('second'));
    resolveDataset(makeDataSet({ name: 'first user' }));

    await vi.waitFor(() =>
      expect(mocks.stepper).toHaveBeenLastCalledWith(
        expect.objectContaining({ saved: 'second user' }),
      ),
    );
    expect(mocks.loadSavedExport).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ name: 'second user' }),
    );
    expect(firstSignal?.aborted).toBe(true);
  } finally {
    session.setToken('a-token');
  }
});

it('shows an error when the dataset fails to load', async () => {
  mocks.getDataset.mockRejectedValue(new Error('500'));
  render(Page);

  expect(
    await screen.findByText('An error occurred while retrieving dataset ds-uuid.'),
  ).toBeInTheDocument();
  expect(mocks.stepper).not.toHaveBeenCalled();
});
