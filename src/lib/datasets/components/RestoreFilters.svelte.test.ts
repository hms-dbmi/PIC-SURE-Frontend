// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { goto } from '$app/navigation';
import { toaster } from '#lib/ui/toaster.ts';

import RestoreFilters from '#lib/datasets/components/RestoreFilters.svelte';
import { QueryVersion } from '#lib/api/picsure/datasets.ts';
import { LogicTree } from '#lib/query/logicTree.svelte.ts';
import {
  createCategoricalFilter,
  createFilterGroup,
  type Filter,
  type FilterInterface,
} from '#lib/query/filter.svelte.ts';
import { filterState, unconsentedFilters } from '#lib/query/filters.svelte.ts';
import { exportState } from '#lib/explorer/index.ts';
import type { QuerySummaryData } from '#lib/query/restore.ts';
import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';

vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/ui/toaster.ts', () => ({ toaster: { success: vi.fn(), error: vi.fn() } }));
const mockConfig = vi.hoisted(() => ({ features: { restoreV2queries: false } }));
vi.mock('#lib/config/config.svelte.ts', () => ({ config: mockConfig }));
const mockFilterState = vi.hoisted(() => ({ all: [] as unknown[], restore: vi.fn() }));
vi.mock('#lib/query/filters.svelte.ts', () => ({
  filterState: mockFilterState,
  unconsentedFilters: vi.fn(),
}));
const mockSession = vi.hoisted(() => ({ ensureConsentsLoaded: vi.fn() }));
vi.mock('#lib/auth/session.svelte.ts', () => ({ session: mockSession }));
vi.mock('#lib/explorer/index.ts', () => ({
  exportState: { replace: vi.fn() },
  mapSearchResultAsExport: vi.fn((searchResult) => ({ conceptPath: searchResult?.conceptPath })),
}));

function queryData(errors: Promise<string[]> = Promise.resolve([])): QuerySummaryData {
  return {
    filterTree: Promise.resolve(new LogicTree<FilterInterface>(createFilterGroup)),
    genomicFilters: Promise.resolve([]),
    exports: Promise.resolve([]),
    errors,
  };
}

const confirmTrigger = () => screen.findByTestId('dataset-restore-filters-trigger');
const unavailableTrigger = () => screen.findByTestId('dataset-restore-popover-trigger');

async function confirmRestore() {
  await fireEvent.click(await confirmTrigger());
  await fireEvent.click(
    within(screen.getByTestId('dataset-restore-filters')).getByRole('button', {
      name: 'Restore Filters',
    }),
  );
}

async function unavailableReason() {
  const trigger = await unavailableTrigger();
  expect(trigger).toHaveAttribute('aria-disabled', 'true');
  await fireEvent.mouseMove(trigger);
  return (await screen.findByRole('tooltip')).textContent?.trim();
}

const ERRORS_REASON =
  "This query can't currently be restored because it has returned errors. Refresh or contact an admin.";

describe('RestoreFilters', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockConfig.features.restoreV2queries = false;
    mockFilterState.all = [];
    vi.mocked(goto).mockResolvedValue();
    mockSession.ensureConsentsLoaded.mockResolvedValue({});
    vi.mocked(unconsentedFilters).mockReturnValue([]);
  });

  it('offers Restore Filters for a V3 query without errors', async () => {
    render(RestoreFilters, { queryData: queryData(), sourceVersion: QueryVersion.V3 });

    expect(await confirmTrigger()).toBeEnabled();
    expect(screen.queryByTestId('dataset-restore-popover-trigger')).not.toBeInTheDocument();
  });

  it('warns before replacing filters the user already has', async () => {
    mockFilterState.all = [{ id: 'age' }];
    render(RestoreFilters, { queryData: queryData(), sourceVersion: QueryVersion.V3 });

    await fireEvent.click(await confirmTrigger());

    expect(
      within(screen.getByTestId('dataset-restore-filters')).getByText(
        'You already have active filters.',
      ),
    ).toBeInTheDocument();
  });

  it('shows the restored toast only once the explorer is reached', async () => {
    let arrive!: () => void;
    vi.mocked(goto).mockReturnValue(new Promise<void>((resolve) => (arrive = resolve)));
    render(RestoreFilters, {
      queryData: queryData(),
      sourceVersion: QueryVersion.V3,
      name: 'cohort',
    });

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

  it('is unavailable when the filters returned errors', async () => {
    render(RestoreFilters, {
      queryData: queryData(Promise.resolve(['\\phs001\\'])),
      sourceVersion: QueryVersion.V3,
    });

    expect(await unavailableReason()).toBe(ERRORS_REASON);
    expect(screen.queryByTestId('dataset-restore-filters-trigger')).not.toBeInTheDocument();
  });

  it('is unavailable, not loading forever, when the filters fail to load', async () => {
    const errors = Promise.reject(new Error('No concept paths found'));
    errors.catch(() => undefined);
    render(RestoreFilters, { queryData: queryData(errors), sourceVersion: QueryVersion.V3 });

    expect(await unavailableTrigger()).toHaveTextContent('Restore Filters');
    expect(await unavailableReason()).toBe(ERRORS_REASON);
  });

  it('keeps restoring a saved V2 query unavailable when the compatibility flag is off', async () => {
    render(RestoreFilters, { queryData: queryData(), sourceVersion: QueryVersion.V2 });

    expect(await unavailableReason()).toBe(
      'Restoring queries made before the OR feature was introduced is not supported.',
    );
    expect(screen.queryByTestId('dataset-restore-filters-trigger')).not.toBeInTheDocument();
  });

  it('offers restoring a saved V2 query when the compatibility flag is on', async () => {
    mockConfig.features.restoreV2queries = true;
    render(RestoreFilters, { queryData: queryData(), sourceVersion: QueryVersion.V2 });

    expect(await confirmTrigger()).toBeEnabled();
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
      return { data: { ...queryData(), filterTree: Promise.resolve(tree) }, tree };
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
      render(RestoreFilters, {
        queryData: savedQueryWithDeniedFilter().data,
        sourceVersion: QueryVersion.V3,
      });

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
      render(RestoreFilters, {
        queryData: savedQueryWithDeniedFilter().data,
        sourceVersion: QueryVersion.V3,
      });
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
      render(RestoreFilters, { queryData: saved.data, sourceVersion: QueryVersion.V3 });
      await confirmRestore();

      const prompt = await screen.findByTestId('dataset-restore-unconsented');
      await fireEvent.click(within(prompt).getByRole('button', { name: 'Restore Without Them' }));

      await waitFor(() => expect(toaster.success).toHaveBeenCalled());
      const [restored] = vi.mocked(filterState.restore).mock.calls[0];
      expect((restored.leafNodes as Filter[]).map((filter) => filter.dataset)).toEqual(['allowed']);
      expect(exportState.replace).toHaveBeenCalledOnce();
      expect(goto).toHaveBeenCalledOnce();
      // The page still shows the dataset as it was saved
      expect(saved.tree.leafNodes).toHaveLength(2);
    });

    it('waits for consents that are still loading, and says so', async () => {
      const { data } = savedQueryWithDeniedFilter();
      const arrive = consentsStillLoading();
      render(RestoreFilters, { queryData: data, sourceVersion: QueryVersion.V3 });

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
      const arrive = consentsStillLoading();
      const { unmount } = render(RestoreFilters, {
        queryData: queryData(),
        sourceVersion: QueryVersion.V3,
      });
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
      render(RestoreFilters, { queryData: queryData(), sourceVersion: QueryVersion.V3 });

      await confirmRestore();
      await settle();

      expect(filterState.restore).not.toHaveBeenCalled();
      expect(exportState.replace).not.toHaveBeenCalled();
      expect(goto).not.toHaveBeenCalled();
    });
  });
});
