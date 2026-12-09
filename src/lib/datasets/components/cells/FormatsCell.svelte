<script lang="ts">
  import type { QueryVariant } from '#lib/api/picsure/datasets.ts';
  import { formatLabels } from '#lib/datasets/rows.ts';
  import { tones } from '#lib/ui/surface.ts';

  interface Props {
    variants: readonly QueryVariant[];
  }

  const { variants }: Props = $props();
  const labels = $derived(formatLabels(variants));
</script>

{#if labels.length}
  <ul class="flex flex-wrap gap-1" aria-label="Formats">
    {#each labels as label (label)}
      <li class="badge {tones['tonal-primary']} rounded-full whitespace-nowrap">{label}</li>
    {/each}
  </ul>
{:else}
  <span class="text-surface-600-400">Not exported yet</span>
{/if}
