<script lang="ts">
  import { resolve } from '$app/paths';
  import { config } from '#lib/config/config.svelte.ts';
  import { canSample } from '#lib/explorer/mode.ts';
  import { exportState, type ExportResultType } from '#lib/explorer/export/export.svelte.ts';
  import type { ExportRowInterface } from '#lib/explorer/export/ExportRow.ts';
  import FormatPreview from '#lib/explorer/export/FormatPreview.svelte';
  import { countOf, formatCount } from '#lib/query/counts/format.ts';
  import { isGenomic } from '#lib/query/filters.svelte.ts';
  import Summary from '#lib/explorer/export/Summary.svelte';
  import DataLimitWarning from '#lib/explorer/export/DataLimitWarning.svelte';
  import { createLog, log } from '#lib/telemetry/logger.ts';
  import ErrorAlert from '#lib/ui/ErrorAlert.svelte';
  import SegmentedControl from '#lib/ui/SegmentedControl.svelte';
  import TimedLoading, { type TimedMessage } from '#lib/ui/TimedLoading.svelte';
  import { cardClass, tones } from '#lib/ui/surface.ts';

  const { rows = [] }: { rows?: ExportRowInterface[] } = $props();

  const CREATING_MESSAGES: TimedMessage[] = [
    { afterMs: 0, text: 'Creating dataset ID…' },
    { afterMs: 7000, text: 'Hang tight. We are still working on it…' },
  ];
  const RETRYING_MESSAGES: TimedMessage[] = [
    { afterMs: 0, text: "Something's taking longer than usual. We are still working on it…" },
  ];

  const boxClass = `${cardClass} bg-white dark:bg-surface-950 border border-surface-300-700 p-4`;

  const FORMATS = [
    {
      type: 'DATAFRAME',
      testId: 'export-type-csv',
      title: 'Data frame (CSV)',
      description:
        'One row per participant, one column per variable. Reads straight into pandas or an R data frame.',
    },
    {
      type: 'DATAFRAME_TIMESERIES',
      testId: 'export-type-timeseries',
      title: 'Time series',
      description:
        'One row per observation, with the date it was recorded. Use it when the same measure is taken more than once.',
    },
    {
      type: 'DATAFRAME_PFB',
      testId: 'export-type-pfb',
      title: 'PFB',
      description:
        'Portable Format for Biomedical Data. Required to hand the cohort off to Terra or Seven Bridges.',
    },
  ] as const satisfies readonly {
    type: ExportResultType;
    testId: string;
    title: string;
    description: string;
  }[];

  const enabled: Record<ExportResultType, boolean> = $derived({
    DATAFRAME: true,
    DATAFRAME_TIMESERIES: config.features.explorer.enableExportTimeseries,
    DATAFRAME_PFB: config.features.explorer.enablePfbExport,
  });

  // Genomic filters narrow the cohort but add no column to the export.
  const variables = $derived(
    rows.flatMap((row) =>
      row.ref && row.name && !('filterType' in row.ref && isGenomic(row.ref)) ? [row.name] : [],
    ),
  );
  const saved = $derived(exportState.savedDataset !== undefined);
  const sampleSize = $derived(config.settings.sampleSize);
  // The size of a cohort that a sample would take whole. Only a count that passed the size check is
  // known; a failed or pending one isn't a small cohort, and an empty one has nobody to sample.
  const smallCohort = $derived.by(() => {
    const total = exportState.cohortTotal;
    const known = exportState.sizeCheck === 'ok' && typeof total === 'number';
    return exportState.sample && known && total > 0 && total <= sampleSize ? total : undefined;
  });

  function selectFormat(type: ExportResultType) {
    log(createLog('EXPORT', 'export.select_type', { type }));
    exportState.setResultType(type);
  }

  function selectAmount(sample: boolean) {
    log(createLog('EXPORT', 'export.select_amount', { sample }));
    exportState.setSample(sample);
  }
</script>

<section class="flex flex-col w-full gap-4">
  <Summary />
  <DataLimitWarning data-testid="export-format-error" />
  {#if exportState.noParticipants}
    <div
      data-testid="export-no-participants"
      class="{cardClass} {tones['tonal-secondary']} flex gap-3 px-4 py-3"
    >
      <i class="fa-solid fa-circle-info mt-1" aria-hidden="true"></i>
      <div>
        <b class="block"
          >No participants matched. You no longer have access to the studies this cohort was built
          from.</b
        >
        The cohort ran against the data you can access today and found nobody. This is not an error in
        your cohort. If you expect access to these studies, check your dbGaP approvals.
      </div>
    </div>
  {/if}
  <fieldset class="contents" disabled={exportState.saving !== undefined}>
    <div class={boxClass}>
      <label for="export-dataset-name" class="block text-lg font-bold">Name your dataset</label>
      {#if !saved}
        <p id="export-dataset-name-hint" class="text-sm mx-0 mb-3">
          You will find it under this name on the Manage Datasets page.
        </p>
      {/if}
      <input
        type="text"
        id="export-dataset-name"
        class="input w-full read-only:bg-surface-100-900 {saved ? 'mt-1' : ''}"
        placeholder="e.g. Obese adults with diabetic markers"
        autocomplete="off"
        aria-describedby="export-dataset-name-hint"
        required
        readonly={saved}
        bind:value={() => exportState.datasetName ?? '', (name) => exportState.setDatasetName(name)}
      />
      {#if saved}
        <p id="export-dataset-name-hint" class="text-sm mx-0 mt-2 mb-0">
          This export is added to your saved dataset.
        </p>
      {/if}
    </div>

    <div class="grid gap-4 md:grid-cols-3">
      <div role="radiogroup" aria-label="Data format" class="flex flex-col gap-3">
        {#each FORMATS.filter((format) => enabled[format.type]) as format (format.type)}
          {@const checked = exportState.resultType === format.type}
          <label
            class="{cardClass} flex gap-3 p-4 cursor-pointer bg-white dark:bg-surface-950 border {checked
              ? 'border-primary-500 ring-1 ring-primary-500'
              : 'border-surface-300-700'}"
          >
            <input
              type="radio"
              class="radio mt-1"
              name="export-format"
              value={format.type}
              data-testid={format.testId}
              {checked}
              onchange={() => selectFormat(format.type)}
            />
            <span>
              <span class="block font-bold">{format.title}</span>
              <span class="block text-sm">{format.description}</span>
            </span>
          </label>
        {/each}
      </div>
      <div class="min-w-0 md:col-span-2">
        <FormatPreview
          resultType={exportState.resultType}
          {variables}
          participants={exportState.participants}
          sample={exportState.sample}
        />
      </div>
    </div>

    {#if canSample()}
      <div class={boxClass} data-testid="export-amount">
        <h3 id="export-amount-title" class="text-lg font-bold">Amount of data</h3>
        <p class="text-sm mx-0 mb-3">
          A sample is a subset of real participant data with the same columns as the full export,
          under the same access rules. Use it to write and test your analysis code first, so you
          only spend the time and compute of a full export once the code is ready.
        </p>
        <div class="flex flex-wrap items-center gap-4">
          <SegmentedControl
            name="export-amount"
            labelledby="export-amount-title"
            value={exportState.sample ? 'sample' : 'full'}
            options={[
              { value: 'full', label: 'Full Dataset' },
              { value: 'sample', label: 'Sample Dataset' },
            ]}
            onchange={(value) => selectAmount(value === 'sample')}
          />
          <span class="text-sm">
            {#if exportState.sample}
              About {formatCount(sampleSize)} participants, drawn from each consent group you can access.
            {:else}
              Every participant in the cohort. Choose this once your analysis code is ready.
            {/if}
          </span>
        </div>
        {#if smallCohort !== undefined}
          <p
            role="status"
            class="{cardClass} {tones[
              'tonal-secondary'
            ]} flex items-center gap-2 mx-0 mb-0 mt-3 px-3 py-2"
          >
            <i class="fa-solid fa-circle-info" aria-hidden="true"></i>
            Your cohort has {countOf(smallCohort, 'participant')}, so a sample would be your whole
            cohort. You will receive the same data either way.
          </p>
        {/if}
      </div>
    {/if}
  </fieldset>

  <p class="text-sm mx-0">
    You can change this later on the <a class="anchor" href={resolve('dataset')}
      >Manage Datasets page</a
    >.
  </p>

  {#if exportState.saving}
    <TimedLoading
      size="micro"
      messages={exportState.saving === 'retrying' ? RETRYING_MESSAGES : CREATING_MESSAGES}
    />
  {:else if exportState.saveFailure?.stage === 'submit'}
    <ErrorAlert title="An error occurred while getting the dataset ID. Please try again later." />
  {:else if exportState.saveFailure}
    {@const { error } = exportState.saveFailure}
    <ErrorAlert
      title="An error occurred while saving your dataset. Please try again. If this problem persists, please contact an administrator."
    >
      {#if typeof error === 'string'}
        <p>{error}</p>
      {/if}
    </ErrorAlert>
  {/if}
</section>
