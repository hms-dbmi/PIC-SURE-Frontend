<script lang="ts">
  import { fetchView } from './api.ts';
  import CellsSummary from './CellsSummary.svelte';
  import WorkbenchCell from './WorkbenchCell.svelte';
  import type { CellItem, ChatCell, WorkbenchCell as Cell } from './types.ts';

  interface Props {
    cells: ChatCell[];
    closed?: boolean;
    /** How many cells the conversation ran before these, so that the numbers carry on. */
    cellsBefore?: number;
    /** One line in place of the cells. The output is still loaded, so opening it is instant. */
    compact?: boolean;
    onopen?: () => void;
  }

  let { cells, closed = false, cellsBefore = 0, compact = false, onopen }: Props = $props();

  // No entry means the fetch has not settled.
  type Loaded = { items: CellItem[]; unavailable: boolean };
  let loaded = $state<Record<string, Loaded>>({});

  $effect(() => {
    if (closed) return;
    const controller = new AbortController();
    for (const cell of cells) {
      const ref = cell.viewRef;
      if (!ref) continue;
      fetchView(ref, controller.signal).then(
        (items) => {
          if (!controller.signal.aborted) loaded[cell.cellId] = { items, unavailable: false };
        },
        () => {
          // Any failure, a 404 included, shows as unavailable; the chat carries on.
          if (!controller.signal.aborted) loaded[cell.cellId] = { items: [], unavailable: true };
        },
      );
    }
    return () => controller.abort();
  });

  const numbered = $derived(
    cells.map((cell, index) => ({ cell, number: cellsBefore + index + 1 })),
  );
  const kept = $derived(numbered.filter(({ cell }) => !cell.change));
  const earlier = $derived(numbered.filter(({ cell }) => cell.change));

  const itemsById = $derived(
    Object.fromEntries(Object.entries(loaded).map(([id, result]) => [id, result.items])),
  );

  function replacementOf(cell: ChatCell): number | undefined {
    if (cell.change?.kind !== 'replaced') return undefined;
    const by = cell.change.by;
    const at = cells.findIndex((c) => c.cellId === by);
    return at < 0 ? undefined : cellsBefore + at + 1;
  }

  function toCell(cell: ChatCell): Cell {
    const result = loaded[cell.cellId];
    const waiting = !closed && !!cell.viewRef && !result;
    return {
      cellId: cell.cellId,
      language: cell.language,
      code: cell.code,
      status: waiting ? 'running' : 'done',
      outcome: cell.outcome,
      unavailable: result?.unavailable,
      closed,
      items: result?.items ?? [],
      change: cell.change,
    };
  }
</script>

{#snippet list(entries: typeof numbered)}
  {#each entries as { cell, number } (cell.cellId)}
    <WorkbenchCell cell={toCell(cell)} {number} replacedBy={replacementOf(cell)} />
  {/each}
{/snippet}

<div data-testid="workbench-cells">
  {#if compact}
    <CellsSummary {cells} {cellsBefore} items={closed ? {} : itemsById} {onopen} />
  {:else}
    {@render list(kept)}
  {/if}
  {#if earlier.length && !compact}
    <details class="text-sm" data-testid="workbench-earlier">
      <summary class="cursor-pointer py-1 text-surface-700-300"
        >{earlier.length} earlier {earlier.length === 1 ? 'attempt' : 'attempts'}</summary
      >
      {@render list(earlier)}
    </details>
  {/if}
</div>
