// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
  searchDictionary: vi.fn(),
  runCrossCount: vi.fn(),
  total: 10,
  explorer: { enableSampleIdCheckbox: true, showTreeStep: false },
}));

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/telemetry/logger.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/telemetry/logger.ts')>()),
  log: vi.fn(),
}));
vi.mock('#lib/explorer/Dictionary.ts', () => ({
  searchDictionary: mocks.searchDictionary,
  getConceptDetails: vi.fn(),
}));
vi.mock('#lib/api/picsure/query.ts', () => ({ runCrossCount: mocks.runCrossCount }));
vi.mock('#lib/query/counts/resultCounts.svelte.ts', () => ({
  resultCountsState: {
    get total() {
      return mocks.total;
    },
    loading: false,
    ensureLoaded: vi.fn(),
    snapshot: { descriptorKey: 'key', summary: { hasError: false } },
  },
}));
vi.mock('#lib/config/config.svelte.ts', () => ({
  config: {
    features: { explorer: mocks.explorer },
    settings: { maxDataPointsForExport: 1000, exportSystemFields: [] },
  },
}));

import ReviewStep from '#lib/explorer/export/ReviewStep.svelte';
import ExportStepper from '#lib/explorer/export/ExportStepper.svelte';
import { exportState, mapSearchResultAsExport } from '#lib/explorer/export/export.svelte.ts';
import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';
import { buildRequest } from '#lib/query/build.ts';

const sampleId = { conceptPath: '\\ds\\SAMPLE_ID\\', name: 'SAMPLE_ID' } as SearchResult;
const intro = /^If you would like to add additional variables/;

function exportedPaths() {
  return exportState.variables.map((variable) => variable.conceptPath);
}

afterEach(() => {
  cleanup();
  mocks.total = 10;
  mocks.explorer.enableSampleIdCheckbox = true;
  exportState.clear();
  vi.clearAllMocks();
});

describe('ReviewStep', () => {
  it.each([
    ['the genomic concept search', () => mocks.searchDictionary.mockRejectedValue(new Error('x'))],
    [
      'the cross count',
      () => {
        mocks.searchDictionary.mockResolvedValue({ content: [sampleId] });
        mocks.runCrossCount.mockRejectedValue(new Error('x'));
      },
    ],
  ])('offers the sample identifiers again when %s fails', async (_step, fail) => {
    fail();
    exportState.add(mapSearchResultAsExport(sampleId));

    render(ReviewStep, { query: buildRequest(null), rows: [] });

    const checkbox = await screen.findByRole('checkbox', { name: 'Include sample identifiers' });
    expect(checkbox).not.toBeChecked();
  });

  it('ticks the box when every genomic sample identifier is already exported', async () => {
    mocks.searchDictionary.mockResolvedValue({ content: [sampleId] });
    mocks.runCrossCount.mockResolvedValue({ [sampleId.conceptPath]: 5 });
    exportState.add(mapSearchResultAsExport(sampleId));

    render(ReviewStep, { query: buildRequest(null), rows: [] });

    await vi.waitFor(() =>
      expect(screen.getByRole('checkbox', { name: 'Include sample identifiers' })).toBeChecked(),
    );
  });

  it('lets the user untick sample identifiers that took the export over the limit', async () => {
    const other = { conceptPath: '\\ds\\SAMPLE_ID_2\\', name: 'SAMPLE_ID_2' } as SearchResult;
    mocks.searchDictionary.mockResolvedValue({ content: [other] });
    mocks.runCrossCount.mockResolvedValue({ [other.conceptPath]: 5 });
    mocks.total = 600;
    render(ReviewStep, { query: buildRequest(null), rows: [] });
    const checkbox = await screen.findByRole('checkbox', { name: 'Include sample identifiers' });
    exportState.add(mapSearchResultAsExport(sampleId));

    await fireEvent.click(checkbox);

    expect(await screen.findByTestId('export-review-error')).toBeVisible();
    await fireEvent.click(
      await screen.findByRole('checkbox', { name: 'Include sample identifiers' }),
    );
    await vi.waitFor(() => expect(screen.queryByTestId('export-review-error')).toBeNull());
  });

  it('shows the intro text, then the checkbox, then the summary, then the table', async () => {
    mocks.searchDictionary.mockResolvedValue({ content: [] });

    const { container } = render(ReviewStep, { query: buildRequest(null), rows: [] });

    const summary = container.querySelector('#export-summary-stats');
    expect(summary).not.toBeNull();
    const order = [
      screen.getByText(intro),
      await screen.findByRole('checkbox', { name: 'Include sample identifiers' }),
      summary!,
      screen.getByRole('table', { name: 'Export summary' }),
    ];
    expect(order[0]).toHaveTextContent(
      'If you would like to add additional variables, click the Back to Explore button. ' +
        'If you would like to include the sample identifiers of your cohort, click the checkbox below.',
    );
    order.slice(1).forEach((element, i) => {
      expect(order[i]!.compareDocumentPosition(element)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    });
  });

  it('drops the checkbox and its sentence when sample identifiers are turned off', () => {
    mocks.explorer.enableSampleIdCheckbox = false;

    render(ReviewStep, { query: buildRequest(null), rows: [] });

    expect(screen.getByText(intro)).toHaveTextContent(
      /^If you would like to add additional variables, click the Back to Explore button\.$/,
    );
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('adds the sample identifiers when ticked and removes them when unticked', async () => {
    mocks.searchDictionary.mockResolvedValue({ content: [sampleId] });
    let resolveCount: (counts: Record<string, number>) => void = () => {};
    mocks.runCrossCount.mockReturnValue(new Promise((resolve) => (resolveCount = resolve)));
    render(ReviewStep, { query: buildRequest(null), rows: [] });
    const checkbox = await screen.findByRole('checkbox', { name: 'Include sample identifiers' });

    await fireEvent.click(checkbox);

    // The table stays while the identifiers load; the loader sits beside the checkbox.
    expect(await screen.findByText('Loading sample IDs')).toBeVisible();
    expect(screen.getByRole('table', { name: 'Export summary' })).toBeVisible();
    expect(checkbox).toBeDisabled();
    resolveCount({ [sampleId.conceptPath]: 5 });
    await vi.waitFor(() => expect(exportedPaths()).toContain(sampleId.conceptPath));
    expect(screen.queryByText('Loading sample IDs')).toBeNull();

    await fireEvent.click(checkbox);

    await vi.waitFor(() => expect(exportedPaths()).not.toContain(sampleId.conceptPath));
    expect(checkbox).not.toBeChecked();
  });

  it('drops a lookup that finishes after the export page was left', async () => {
    mocks.searchDictionary.mockResolvedValue({ content: [sampleId] });
    let resolveCount: (counts: Record<string, number>) => void = () => {};
    mocks.runCrossCount.mockReturnValue(new Promise((resolve) => (resolveCount = resolve)));
    render(ReviewStep, { query: buildRequest(null), rows: [] });
    await fireEvent.click(
      await screen.findByRole('checkbox', { name: 'Include sample identifiers' }),
    );
    await vi.waitFor(() => expect(mocks.runCrossCount).toHaveBeenCalled());

    cleanup();
    exportState.clear();
    resolveCount({ [sampleId.conceptPath]: 5 });
    await new Promise((resolve) => setTimeout(resolve));

    expect(exportedPaths()).toEqual([]);
  });

  it('locks Next until the sample identifiers it looks up are added', async () => {
    mocks.searchDictionary.mockResolvedValue({ content: [sampleId] });
    let resolveCount: (counts: Record<string, number>) => void = () => {};
    mocks.runCrossCount.mockReturnValue(new Promise((resolve) => (resolveCount = resolve)));
    render(ExportStepper);
    const next = screen.getByTestId('ui-stepper-next');
    expect(next).toBeEnabled();

    await fireEvent.click(
      await screen.findByRole('checkbox', { name: 'Include sample identifiers' }),
    );

    await vi.waitFor(() => expect(next).toBeDisabled());
    resolveCount({ [sampleId.conceptPath]: 5 });
    await vi.waitFor(() => expect(next).toBeEnabled());
    expect(exportedPaths()).toContain(sampleId.conceptPath);
  });
});
