// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
  submitQuery: vi.fn(),
  createDatasetName: vi.fn(),
  log: vi.fn(),
  canSample: true,
  total: 1861,
  explorer: { enablePfbExport: true, enableExportTimeseries: false },
}));

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('#lib/api/picsure/query.ts', () => ({ submitQuery: mocks.submitQuery }));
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
    settings: { exportSystemFields: [], maxDataPointsForExport: 0, sampleSize: 100 },
  },
}));

import { config } from '#lib/config/config.svelte.ts';
import DataFormatStep from '#lib/explorer/export/DataFormatStep.svelte';
import { exportState, mapSearchResultAsExport } from '#lib/explorer/export/export.svelte.ts';
import { buildRequest, filterConcepts } from '#lib/query/build.ts';
import {
  createAnyRecordOfFilter,
  createGenomicFilter,
  createRequiredFilter,
} from '#lib/query/filter.svelte.ts';
import {
  phenotypicFilter,
  phenotypicGroup,
  searchResult,
} from '../../../../tests/support/fixtures/cohort.ts';
import { makeSavedExport } from '../../../../tests/support/fixtures/datasets.ts';

const smallCohort =
  /^Your cohort has 64 participants, so a sample would be your whole cohort\. You will receive the same data either way\.$/;

afterEach(() => {
  cleanup();
  mocks.canSample = true;
  mocks.total = 1861;
  mocks.explorer.enablePfbExport = true;
  mocks.explorer.enableExportTimeseries = false;
  config.settings.exportSystemFields = [];
  exportState.resetStepper();
  vi.clearAllMocks();
});

describe('DataFormatStep', () => {
  it('lays out the name, each choice under its heading with a note that it can change later', () => {
    const { container } = render(DataFormatStep);

    const name = screen.getByLabelText('Name Your Dataset');
    const formats = screen.getByRole('radiogroup', { name: 'Choose a Data Format' });
    const preview = screen.getByTestId('format-preview');
    const amount = screen.getByRole('radiogroup', {
      name: 'Select the Full Dataset or Sample Dataset',
    });
    const [formatNote, amountNote] = screen
      .getAllByRole('link', { name: 'Manage Datasets page' })
      .map((link) => {
        expect(link.getAttribute('href')).toBe('/dataset');
        return link.closest('p')!;
      });
    const order = [name, formatNote, formats, preview, amountNote, amount];
    const all = [...container.querySelectorAll('*')];
    expect(order.map((element) => all.indexOf(element))).toEqual(
      order.map((element) => all.indexOf(element)).toSorted((a, b) => a - b),
    );
    expect(
      [formatNote, amountNote].map((note) => note.textContent?.replace(/\s+/g, ' ').trim()),
    ).toEqual([
      'You can change the data format later on the Manage Datasets page.',
      'You can switch between the Full and Sample Dataset later on the Manage Datasets page.',
    ]);
  });

  it.each([
    [{ enablePfbExport: true, enableExportTimeseries: true }, ['CSV', 'Time series', 'PFB']],
    [{ enablePfbExport: false, enableExportTimeseries: false }, ['CSV']],
  ])('offers the formats the flags allow (%o)', (flags, labels) => {
    Object.assign(mocks.explorer, flags);
    render(DataFormatStep);

    const radios = screen.getAllByRole('radio', { name: /Data frame|Time series|PFB/ });
    expect(
      radios.map((radio) => radio.closest('label')?.querySelector('.font-bold')?.textContent),
    ).toEqual(labels.map((label) => (label === 'CSV' ? 'Data frame (CSV)' : label)));
    expect(screen.getByRole('radio', { name: /Data frame \(CSV\)/ })).toBeChecked();
  });

  it('previews and logs the chosen format', async () => {
    render(DataFormatStep);

    await fireEvent.click(screen.getByRole('radio', { name: /PFB/ }));

    expect(exportState.resultType).toBe('DATAFRAME_PFB');
    expect(screen.getByText('Data dictionary')).toBeTruthy();
    expect(mocks.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'export.select_type',
        metadata: { type: 'DATAFRAME_PFB' },
      }),
    );
  });

  it('leaves out full or sample when the user cannot sample', () => {
    mocks.canSample = false;
    render(DataFormatStep);

    expect(screen.queryByText('Select the Full Dataset or Sample Dataset')).toBeNull();
    expect(screen.queryByRole('radio', { name: 'Sample Dataset' })).toBeNull();
  });

  it('logs the chosen amount and previews a sample', async () => {
    render(DataFormatStep);
    expect(screen.getByRole('radio', { name: 'Full Dataset' })).toBeChecked();

    await fireEvent.click(screen.getByRole('radio', { name: 'Sample Dataset' }));

    await waitFor(() => expect(exportState.sample).toBe(true));
    expect(mocks.log).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'export.select_amount', metadata: { sample: true } }),
    );
    expect(screen.getByTestId('format-preview-sentence').textContent).toMatch(
      /100 participants \(sample\)\.$/,
    );
    expect(screen.getByText(/About 100 participants, drawn from each consent group/)).toBeTruthy();
    expect(screen.queryByText(smallCohort)).toBeNull();
  });

  it('says a sample of a small cohort is the whole cohort', async () => {
    mocks.total = 64;
    render(DataFormatStep);
    expect(screen.queryByText(smallCohort)).toBeNull();

    await fireEvent.click(screen.getByRole('radio', { name: 'Sample Dataset' }));

    expect((await screen.findByRole('status')).textContent?.replace(/\s+/g, ' ').trim()).toMatch(
      smallCohort,
    );
  });

  it('shows the timed loader and freezes the choices while the dataset saves', async () => {
    let finish: (value: { picsureResultId: string }) => void = () => {};
    mocks.submitQuery.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    exportState.setDatasetName('mine');
    render(DataFormatStep);

    const saved = exportState.saveDataset();

    expect(await screen.findByText('Creating dataset ID…')).toBeTruthy();
    expect(screen.getByLabelText('Name Your Dataset')).toBeDisabled();
    expect(screen.getByRole('radio', { name: /PFB/ })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Sample Dataset' })).toBeDisabled();
    finish({ picsureResultId: 'id' });
    await saved;
    await waitFor(() => expect(screen.queryByText('Creating dataset ID…')).toBeNull());
    expect(screen.getByLabelText('Name Your Dataset')).toBeEnabled();
  });

  it('says when the dataset ID could not be created', async () => {
    mocks.submitQuery.mockRejectedValue(new Error('unavailable'));
    exportState.setDatasetName('mine');
    render(DataFormatStep);

    await exportState.saveDataset();

    expect(
      await screen.findByText(
        'An error occurred while getting the dataset ID. Please try again later.',
      ),
    ).toBeTruthy();
  });

  it('says why a name was refused on the field itself, until the name changes', async () => {
    exportState.setDatasetName('bad@name');
    render(DataFormatStep);
    const name = screen.getByLabelText('Name Your Dataset');

    await exportState.saveDataset();

    expect(await screen.findByRole('alert')).toHaveTextContent(/^Name can only contain letters/);
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription(/Name can only contain letters/);
    expect(screen.queryByText(/An error occurred while saving your dataset/)).toBeNull();

    await fireEvent.input(name, { target: { value: 'good name' } });
    expect(name).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says when the dataset could not be saved under its name, without blaming the name', async () => {
    mocks.submitQuery.mockResolvedValueOnce({ picsureResultId: 'query-1' });
    mocks.createDatasetName.mockRejectedValueOnce(new Error('unavailable'));
    exportState.setDatasetName('mine');
    render(DataFormatStep);

    await exportState.saveDataset();

    expect(await screen.findByText(/^An error occurred while saving your dataset/)).toBeTruthy();
    expect(screen.getByLabelText('Name Your Dataset')).not.toHaveAttribute('aria-invalid', 'true');
  });

  it('flags a missing name once the user leaves it or picks a format, and clears it once named', async () => {
    render(DataFormatStep);
    const name = screen.getByLabelText('Name Your Dataset');
    expect(name).not.toHaveAttribute('aria-invalid', 'true');

    await fireEvent.click(screen.getByRole('radio', { name: /PFB/ }));
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription(/A dataset name is required\.$/);

    await fireEvent.input(name, { target: { value: 'Obese adults' } });
    expect(name).not.toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText('A dataset name is required.')).toBeNull();
  });

  it('flags a name left empty when the field loses focus', async () => {
    render(DataFormatStep);
    const name = screen.getByLabelText('Name Your Dataset');

    await fireEvent.blur(name);
    expect(screen.getByText('A dataset name is required.')).toBeTruthy();
  });

  it('locks the name of a saved dataset, says the export joins it, and drops the change-later notes', () => {
    exportState.openSavedDataset(
      makeSavedExport({ name: 'Obese adults, diabetic markers', participants: 64 }),
    );
    render(DataFormatStep);

    const name = screen.getByLabelText('Name Your Dataset');
    expect(name).toHaveValue('Obese adults, diabetic markers');
    expect(name).toHaveAttribute('readonly');
    expect(name).toHaveAccessibleDescription('This export is added to your saved dataset.');
    expect(
      screen.queryByText('You will find it under this name on the Manage Datasets page.'),
    ).toBeNull();
    expect(screen.queryByRole('link', { name: 'Manage Datasets page' })).toBeNull();
  });

  it('warns when a saved dataset could not be counted', () => {
    exportState.openSavedDataset(makeSavedExport({ name: 'Adults', participants: undefined }));
    render(DataFormatStep);

    expect(screen.getByTestId('export-format-error')).toHaveTextContent(
      "We couldn't count the participants in your cohort",
    );
  });

  it("doesn't call a cohort it couldn't count small when sampling it", async () => {
    exportState.openSavedDataset(makeSavedExport({ name: 'Adults', participants: undefined }));
    render(DataFormatStep);

    await fireEvent.click(screen.getByRole('radio', { name: 'Sample Dataset' }));

    await waitFor(() => expect(exportState.sample).toBe(true));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says a sample of a small saved dataset is the whole dataset', async () => {
    exportState.openSavedDataset(makeSavedExport({ name: 'Adults', participants: 64 }));
    render(DataFormatStep);

    await fireEvent.click(screen.getByRole('radio', { name: 'Sample Dataset' }));

    expect((await screen.findByRole('status')).textContent?.replace(/\s+/g, ' ').trim()).toMatch(
      smallCohort,
    );
  });

  it('previews the columns the export selects, each once, named as the review step names them', () => {
    config.settings.exportSystemFields = ['\\_consents\\'];
    const age = { ...searchResult('\\phs1\\age\\'), display: 'Age at screening' };
    const visit = searchResult('\\phs1\\visit\\');
    const filters = [
      createRequiredFilter(age),
      createAnyRecordOfFilter(visit, {
        ...visit,
        children: [searchResult('\\phs1\\visit\\height\\')],
      }),
      createGenomicFilter({ Gene_with_variant: ['BRCA1'] }),
    ];
    exportState.setRequest(
      buildRequest(null, 'COUNT', (query) => {
        query.phenotypicClause = phenotypicGroup(
          'AND',
          phenotypicFilter(age.conceptPath, { phenotypicFilterType: 'REQUIRED' }),
          phenotypicFilter(visit.conceptPath, { phenotypicFilterType: 'ANY_RECORD_OF' }),
        );
        return { ...query, select: filterConcepts(query, filters) };
      }),
    );
    const variable = mapSearchResultAsExport(age);
    exportState.add(variable);
    render(DataFormatStep, {
      rows: [
        { variableId: '\\_Patient ID\\', name: 'Patient ID' },
        { variableId: '\\_consents\\', name: '_consents' },
        ...filters.map((filter) => ({
          ref: filter,
          variableId: filter.id,
          name: filter.searchResult?.display || filter.variableName,
        })),
        { ref: variable, variableId: variable.conceptPath, name: variable.display },
      ],
    });

    const columns = screen.getAllByRole('columnheader').map((th) => th.textContent?.trim());
    expect(columns).toEqual(['Patient ID', 'Age at screening', 'height', '…']);
  });

  it("leaves the count out of the preview when the saved dataset couldn't be counted", () => {
    exportState.openSavedDataset(makeSavedExport({ name: 'Adults', participants: undefined }));
    render(DataFormatStep);

    expect(screen.getByTestId('format-preview-sentence').textContent).toMatch(
      /Values are placeholders\.$/,
    );
  });

  it('says a saved dataset that now counts nobody has no participants, not a small cohort', async () => {
    exportState.openSavedDataset(makeSavedExport({ name: 'Adults', participants: 0 }));
    render(DataFormatStep);

    expect(screen.getByTestId('export-no-participants')).toHaveTextContent(
      'No participants matched. You no longer have access to the studies this cohort was built from.',
    );
    await fireEvent.click(screen.getByRole('radio', { name: 'Sample Dataset' }));
    await waitFor(() => expect(exportState.sample).toBe(true));
    expect(screen.queryByText(/so a sample would be your whole cohort/)).toBeNull();
  });

  it('formats the counts it states the same way, in the singular for one', async () => {
    mocks.total = 1;
    render(DataFormatStep);

    await fireEvent.click(screen.getByRole('radio', { name: 'Sample Dataset' }));

    expect((await screen.findByRole('status')).textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Your cohort has 1 participant, so a sample would be your whole cohort. You will receive the same data either way.',
    );
    expect(screen.getByTestId('format-preview-sentence').textContent).toMatch(
      /1 participant \(sample\)\.$/,
    );
  });
});
