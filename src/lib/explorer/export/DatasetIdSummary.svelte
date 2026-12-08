<script lang="ts">
  import { exportState, type ExportResultType } from '#lib/explorer/export/export.svelte.ts';
  import CopyButton from '#lib/ui/CopyButton.svelte';

  const { participants }: { participants: number } = $props();

  const FORMAT_LABELS: Record<ExportResultType, string> = {
    DATAFRAME: 'Data Frame or CSV',
    DATAFRAME_TIMESERIES: 'Time series',
    DATAFRAME_PFB: 'PFB',
  };

  const amount = $derived(exportState.sample ? 'Sample Dataset' : 'Full Dataset');
  const noun = $derived(participants === 1 ? 'participant' : 'participants');
</script>

<table class="table" data-testid="export-dataset-summary">
  <tbody>
    <tr>
      <td>Dataset ID Name:</td>
      <td class="text-surface-700-300" data-testid="export-dataset-name">
        {exportState.datasetName}
      </td>
    </tr>
    <tr>
      <td>Dataset ID:</td>
      <td class="text-surface-700-300" data-testid="export-dataset-id">
        <span class="monospace">{exportState.datasetId}</span>
        {#if exportState.datasetId}
          <CopyButton useIcon triggerTitle="Copy Dataset ID" itemToCopy={exportState.datasetId} />
        {/if}
      </td>
    </tr>
    <tr>
      <td>Data:</td>
      <td class="text-surface-700-300" data-testid="export-dataset-data">
        {FORMAT_LABELS[exportState.resultType]} · {amount} ({participants.toLocaleString()}
        {noun})
      </td>
    </tr>
  </tbody>
</table>
