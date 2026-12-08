<script lang="ts">
  import { resolve } from '$app/paths';
  import { onDestroy, onMount, untrack } from 'svelte';
  import { goto } from '$app/navigation';
  import { accessChanged } from '#lib/api/picsure/lastRun.ts';
  import { config } from '#lib/config/config.svelte.ts';
  import type { ExportRowInterface } from '#lib/explorer/export/ExportRow.ts';
  import { ExportStatusError } from '#lib/api/picsure/query.ts';
  import { exportState, type SavedDatasetExport } from '#lib/explorer/export/export.svelte.ts';
  import { filterState } from '#lib/query/filters.svelte.ts';
  import Stepper from '#lib/ui/stepper/Stepper.svelte';
  import Step from '#lib/ui/stepper/Step.svelte';
  import ErrorAlert from '#lib/ui/ErrorAlert.svelte';
  import Loading from '#lib/ui/Loading.svelte';
  // Steps
  import ReviewStep from './ReviewStep.svelte';
  import TreeStep from './TreeStep.svelte';
  import DataFormatStep from './DataFormatStep.svelte';
  import DataFrameSteps from './DataFrameSteps.svelte';
  import PfbExport from './PfbExport.svelte';
  import DownloadButton from './DownloadButton.svelte';
  import Summary from './Summary.svelte';
  import DatasetIdSummary from './DatasetIdSummary.svelte';
  import { dataFrameSteps, followStepsText, pfbSteps } from './analysisSteps.ts';
  import { dataPoints } from './dataPoints.ts';
  import { log, createLog } from '#lib/telemetry/logger.ts';
  import { buildRequest, filterConcepts } from '#lib/query/build.ts';
  import AccessChangedAlert from './AccessChangedAlert.svelte';

  const { rows = [], saved }: { rows?: ExportRowInterface[]; saved?: SavedDatasetExport } =
    $props();

  const savedDataset = untrack(() => saved);

  let statusPromise: Promise<unknown> = $state(Promise.resolve());
  let loadingSampleIds = $state(false);

  const resultType = $derived(exportState.request.query.expectedResultType);
  const isDataFrame = $derived(resultType === 'DATAFRAME' || resultType === 'DATAFRAME_TIMESERIES');
  const showPfbExportStep = $derived(
    resultType === 'DATAFRAME_PFB' && config.features.explorer.enablePfbExport,
  );
  const followSteps = $derived(
    isDataFrame
      ? followStepsText(dataFrameSteps().length)
      : showPfbExportStep
        ? followStepsText(pfbSteps().length)
        : '',
  );

  if (savedDataset) {
    exportState.resetStepper();
    exportState.openSavedDataset(savedDataset);
  }
  onMount(() => {
    if (savedDataset) return;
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
    goto(
      savedDataset
        ? resolve('/(picsure)/(authorized)/dataset/[uuid]', { uuid: savedDataset.uuid })
        : resolve('explorer'),
    );
  }
</script>

<Stepper
  class="min-w-0 flex-1 h-full m-8"
  start={savedDataset ? 'data-format' : undefined}
  oncomplete={onComplete}
  onnext={onNextHandler}
  onback={onBackHandler}
  buttonCompleteLabel="Done"
>
  <Step
    name="review"
    label="Cohort Details"
    locked={exportState.sizeCheck !== 'ok' || loadingSampleIds}
  >
    {#snippet header()}Review Cohort Details:{/snippet}
    <ReviewStep query={exportState.request} {rows} bind:loadingSampleIds />
  </Step>
  {#if config.features.explorer.showTreeStep && !savedDataset}
    <Step name="select-variables" label="Select Variables" locked={exportState.sizeCheck !== 'ok'}>
      {#snippet header()}Finalize Data:{/snippet}
      <TreeStep />
    </Step>
  {/if}
  <Step
    name="data-format"
    label="Data Format"
    locked={!exportState.hasName || exportState.sizeCheck !== 'ok' || exportState.noParticipants}
  >
    {#snippet header()}Choose a Data Format:{/snippet}
    <DataFormatStep {rows} />
  </Step>
  <Step name="start" label="Start Analysis" locked={exportState.downloadLocked}>
    {#snippet header()}{`Start Analysis: ${followSteps}`.trim()}{/snippet}
    <section class="flex flex-col w-full h-full">
      {#if exportState.sample}
        <Summary
          participants={exportState.participants}
          dataPoints={dataPoints(exportState.participants, exportState.variableCount)}
        />
      {:else}
        <Summary />
      {/if}
      <DatasetIdSummary />
      {#await statusPromise}
        <Loading ring size="medium" label="Preparing" />
      {:then}
        {#if accessChanged(exportState.lastRun)}
          <AccessChangedAlert previousRunAt={exportState.lastRun?.previousRunAt} />
        {/if}
        {#if isDataFrame || showPfbExportStep}
          {#if isDataFrame}
            <DataFrameSteps />
          {:else}
            <PfbExport />
          {/if}
          {#if config.features.explorer.allowDownload}
            <div class="flex justify-center pt-4">
              <DownloadButton query={exportState.request} datasetId={exportState.datasetId} />
            </div>
          {/if}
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
