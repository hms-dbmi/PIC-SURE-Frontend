<script lang="ts">
  import { resolve } from '$app/paths';

  import type { DataSet } from '#lib/api/picsure/datasets.ts';
  import { savedDate } from '#lib/datasets/rows.ts';
  import CopyButtonCell from '#lib/datasets/components/cells/CopyButtonCell.svelte';

  interface Props {
    dataset: DataSet;
  }

  const { dataset }: Props = $props();
  const saved = $derived(savedDate(dataset));
</script>

<div class="flex flex-col gap-1">
  <a
    href={resolve('/(picsure)/(authorized)/dataset/[uuid]', { uuid: dataset.uuid })}
    class="anchor font-semibold"
    data-testid="dataset-name-{dataset.uuid}"
    onclick={(event) => event.stopPropagation()}>{dataset.name}</a
  >
  {#if saved}
    <span class="text-xs text-surface-600-400">Saved {saved}</span>
  {/if}
  <div class="flex flex-wrap items-center gap-2 text-xs">
    <span class="font-semibold">Dataset ID</span>
    <CopyButtonCell value={dataset.queryId} />
  </div>
</div>
