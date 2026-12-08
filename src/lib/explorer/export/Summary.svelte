<script lang="ts">
  import { onMount } from 'svelte';
  import { exportState } from '#lib/explorer/export/export.svelte.ts';
  import { resultCountsState } from '#lib/query/counts/resultCounts.svelte.ts';
  import type { PatientCount } from '#lib/query/counts/format.ts';

  let { participants, dataPoints }: { participants?: number; dataPoints?: number } = $props();

  const participantCount = $derived(participants ?? resultCountsState.total ?? 0);
  const dataPointCount = $derived(dataPoints ?? exportState.dataPoints ?? 0);

  /** Locale-formats numbers; obfuscated counts such as "< 10" arrive as strings and pass through. */
  function format(count: PatientCount): string {
    return typeof count === 'number' ? count.toLocaleString() : String(count);
  }

  function noun(count: PatientCount, singular: string, plural: string): string {
    return count === 1 ? singular : plural;
  }

  onMount(async () => {
    await resultCountsState.ensureLoaded(() => false);
  });
</script>

<div id="export-summary-stats" class="mb-5 text-base text-surface-600">
  <span id="export-summary-participants">{format(participantCount)}</span>
  {noun(participantCount, 'participant', 'participants')} ·
  <span id="export-summary-variables">{format(exportState.variableCount)}</span>
  {noun(exportState.variableCount, 'variable', 'variables')} selected ·
  <span id="export-summary-data-points">{format(dataPointCount)}</span>
  {noun(dataPointCount, 'data point', 'data points')}
</div>
