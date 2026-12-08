<script lang="ts">
  import { resolve } from '$app/paths';

  import type { DataSet } from '#lib/api/picsure/datasets.ts';
  import { accessChanged } from '#lib/api/picsure/lastRun.ts';
  import { savedDate } from '#lib/datasets/rows.ts';
  import CopyButtonCell from '#lib/datasets/components/cells/CopyButtonCell.svelte';

  interface Props {
    dataset: DataSet;
  }

  const { dataset }: Props = $props();
  const saved = $derived(savedDate(dataset));
  const changed = $derived(dataset.variants.some(accessChanged));
</script>

<div class="flex flex-col gap-1">
  <a
    href={resolve('/(picsure)/(authorized)/dataset/[uuid]', { uuid: dataset.uuid })}
    class="anchor font-semibold"
    data-testid="dataset-name-{dataset.uuid}">{dataset.name}</a
  >
  {#if changed}
    <span class="text-xs text-warning-800-200" data-testid="dataset-access-changed-{dataset.uuid}">
      <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
      Your access changed since the last export
    </span>
  {:else if saved}
    <span class="text-xs text-surface-600-400">Saved {saved}</span>
  {/if}
  <div class="flex flex-wrap items-center gap-2 text-xs">
    <span class="font-semibold">Dataset ID</span>
    <CopyButtonCell value={dataset.queryId} />
  </div>
</div>
