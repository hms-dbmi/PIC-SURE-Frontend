<script lang="ts">
  import { onMount } from 'svelte';
  import { exportState } from '#lib/explorer/export/export.svelte.ts';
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

  /**
   * Locale-formats numbers; obfuscated counts such as "< 10" and the pending placeholder arrive as
   * strings and pass through.
   */
  function format(count: string | number): string {
    return typeof count === 'number' ? count.toLocaleString() : count;
  }

  function noun(count: string | number, singular: string, plural: string): string {
    return count === 1 ? singular : plural;
  }

  onMount(async () => {
    if (!exportState.savedDataset) await resultCountsState.ensureLoaded(() => false);
  });
</script>

<div id="export-summary-stats" class="mb-5 self-start text-base text-surface-600">
  {#if participantCount === undefined}
    <span id="export-summary-participants">participants unavailable</span> ·
  {:else}
    <span id="export-summary-participants">{format(participantCount)}</span>
    {noun(participantCount, 'participant', 'participants')} ·
  {/if}
  <span id="export-summary-variables">{format(exportState.variableCount)}</span>
  {noun(exportState.variableCount, 'variable', 'variables')} selected ·
  {#if dataPointCount === undefined}
    <span id="export-summary-data-points">data points unavailable</span>
  {:else}
    <span id="export-summary-data-points">{format(dataPointCount)}</span>
    {noun(dataPointCount, 'data point', 'data points')}
  {/if}
</div>
