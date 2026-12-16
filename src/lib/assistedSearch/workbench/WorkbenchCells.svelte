<script lang="ts">
  import { fetchView } from './api.ts';
  import WorkbenchCell from './WorkbenchCell.svelte';
  import type { CellItem, ChatCell, WorkbenchCell as Cell } from './types.ts';

  interface Props {
    cells: ChatCell[];
    closed?: boolean;
  }

  let { cells, closed = false }: Props = $props();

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

  function replacementOf(cell: ChatCell): number | undefined {
    if (cell.change?.kind !== 'replaced') return undefined;
    const by = cell.change.by;
    const at = cells.findIndex((c) => c.cellId === by);
    return at < 0 ? undefined : at + 1;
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

<div data-testid="workbench-cells">
  {#each cells as cell, index (cell.cellId)}
    <WorkbenchCell cell={toCell(cell)} number={index + 1} replacedBy={replacementOf(cell)} />
  {/each}
</div>
