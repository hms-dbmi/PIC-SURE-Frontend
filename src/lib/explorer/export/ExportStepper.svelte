<script lang="ts">
  import { resolve } from '$app/paths';
  import { onDestroy, onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import { config } from '#lib/config/config.svelte.ts';
  import type { ExportRowInterface } from '#lib/explorer/export/ExportRow.ts';
  import { ExportStatusError, exportState } from '#lib/explorer/export/export.svelte.ts';
  import { filterState } from '#lib/query/filters.svelte.ts';
  import Stepper from '#lib/ui/stepper/Stepper.svelte';
  import Step from '#lib/ui/stepper/Step.svelte';
  import ErrorAlert from '#lib/ui/ErrorAlert.svelte';
  import Loading from '#lib/ui/Loading.svelte';
  // Steps
  import ReviewStep from './ReviewStep.svelte';
  import TreeStep from './TreeStep.svelte';
  import DataFormatStep from './DataFormatStep.svelte';
  import TabbedAnalysisStep from './TabbedAnalysisStep.svelte';
  import PfbExport from './PfbExport.svelte';
  import AnalysisPlatformLinks from './AnalysisPlatformLinks.svelte';
  import DownloadButton from './DownloadButton.svelte';
  import Summary from './Summary.svelte';
  import DatasetIdSummary from './DatasetIdSummary.svelte';
  import { dataFrameSteps, followStepsText } from './analysisSteps.ts';
  import { resultCountsState } from '#lib/query/counts/resultCounts.svelte.ts';
  import { log, createLog } from '#lib/telemetry/logger.ts';
  import { buildRequest, filterConcepts } from '#lib/query/build.ts';

  const { rows = [] }: { rows?: ExportRowInterface[] } = $props();

  let statusPromise: Promise<unknown> = $state(Promise.resolve());

  const resultType = $derived(exportState.request.query.expectedResultType);
  const isDataFrame = $derived(resultType === 'DATAFRAME' || resultType === 'DATAFRAME_TIMESERIES');
  const showPfbExportStep = $derived(
    resultType === 'DATAFRAME_PFB' && config.features.explorer.enablePfbExport,
  );
  const followSteps = $derived(isDataFrame ? followStepsText(dataFrameSteps().length) : '');
  const participants = $derived.by(() => {
    const total = typeof resultCountsState.total === 'number' ? resultCountsState.total : 0;
    return exportState.sample ? Math.min(total, config.settings.sampleSize) : total;
  });

  onMount(() => {
    exportState.resetStepper();
    exportState.setRequest(
      buildRequest(filterState.queryFilters, 'COUNT', (query) => {
        // populate selected export columns from filters
        query.select = [
          ...new Set([...query.select, ...filterConcepts(query, filterState.phenotypic)]),
        ];
        return query;
      }),
    );
  });
  onDestroy(() => exportState.resetStepper());

  async function onNextHandler(step: number, stepName: string): Promise<boolean> {
    if (stepName === 'start') {
      if (!(await exportState.saveDataset())) return false;
      statusPromise = exportState.waitForExport();
    }
    log(createLog('EXPORT', 'export.stepper_next', { step, stepName }));
    return true;
  }

  function onBackHandler(step: number, stepName: string) {
    log(createLog('EXPORT', 'export.stepper_back', { step, stepName }));
  }

  function onComplete() {
    log(
      createLog('EXPORT', 'export.stepper.complete', {
        datasetId: exportState.datasetId,
        resultType: exportState.resultType,
      }),
    );
    exportState.resetStepper();
    goto(resolve('explorer'));
  }
</script>

<Stepper
  class="min-w-0 flex-1 h-full m-8"
  oncomplete={onComplete}
  onnext={onNextHandler}
  onback={onBackHandler}
  buttonCompleteLabel="Done"
>
  <Step name="review" label="Cohort Details" locked={exportState.sizeCheck !== 'ok'}>
    {#snippet header()}Review Cohort Details:{/snippet}
    <ReviewStep query={exportState.request} {rows} />
  </Step>
  {#if config.features.explorer.showTreeStep}
    <Step name="select-variables" label="Select Variables" locked={exportState.sizeCheck !== 'ok'}>
      {#snippet header()}Finalize Data:{/snippet}
      <TreeStep />
    </Step>
  {/if}
  <Step name="data-format" label="Data Format" locked={!exportState.hasName}>
    {#snippet header()}Choose a Data Format:{/snippet}
    <DataFormatStep {rows} />
  </Step>
  <Step name="start" label="Start Analysis" locked={exportState.downloadLocked}>
    {#snippet header()}{`Start Analysis: ${followSteps}`.trim()}{/snippet}
    <section class="flex flex-col w-full h-full">
      {#if exportState.sample}
        <Summary {participants} dataPoints={participants * exportState.variableCount} />
      {:else}
        <Summary />
      {/if}
      <DatasetIdSummary {participants} />
      {#await statusPromise}
        <Loading ring size="medium" label="Preparing" />
      {:then}
        {#if isDataFrame}
          <TabbedAnalysisStep />
          {#if config.features.explorer.allowDownload}
            <div class="flex justify-center pt-4">
              <DownloadButton query={exportState.request} datasetId={exportState.datasetId} />
            </div>
          {/if}
        {:else if showPfbExportStep}
          <PfbExport />
          <AnalysisPlatformLinks />
        {/if}
      {:catch e}
        <div class="flex justify-center">
          <ErrorAlert
            title="An error occurred while preparing your dataset. Please try again. If this problem persists, please
            contact an administrator."
          >
            {#if e instanceof ExportStatusError}
              <p>{e.message}</p>
            {/if}
          </ErrorAlert>
          <div class="hidden">{e}</div>
        </div>
      {/await}
    </section>
  </Step>
</Stepper>
