<script lang="ts">
  import { onMount } from 'svelte';
  import { exportState } from '#lib/explorer/export/export.svelte.ts';
  import { formatCount, pluralize } from '#lib/query/counts/format.ts';
  import { resultCountsState } from '#lib/query/counts/resultCounts.svelte.ts';

  let { participants, dataPoints }: { participants?: number; dataPoints?: number } = $props();

  const sizeCheck = $derived(exportState.sizeCheck);
  const countFailed = $derived(
    !exportState.savedDataset && resultCountsState.snapshot.summary.hasError,
  );
  const participantCount = $derived(
    participants ??
      (sizeCheck === 'pending' ? '…' : countFailed ? undefined : exportState.cohortTotal),
  );
  const dataPointCount = $derived(
    dataPoints ??
      (sizeCheck === 'pending'
        ? '…'
        : sizeCheck === 'unknown'
          ? undefined
          : exportState.dataPoints),
  );

  onMount(async () => {
    if (!exportState.savedDataset) await resultCountsState.ensureLoaded(() => false);
  });
</script>

<div id="export-summary-stats" class="mb-5 self-start text-base text-surface-600">
  {#if participantCount === undefined}
    <span id="export-summary-participants">participants unavailable</span>
  {:else}
    <span id="export-summary-participants">{formatCount(participantCount)}</span>
    {pluralize(participantCount, 'participant', 'participants')}
  {/if}
  ·
  <span id="export-summary-variables">{formatCount(exportState.variableCount)}</span>
  {pluralize(exportState.variableCount, 'variable', 'variables')} selected ·
  {#if dataPointCount === undefined}
    <span id="export-summary-data-points">data points unavailable</span>
  {:else}
    <span id="export-summary-data-points">{formatCount(dataPointCount)}</span>
    {pluralize(dataPointCount, 'data point', 'data points')}
  {/if}
</div>
