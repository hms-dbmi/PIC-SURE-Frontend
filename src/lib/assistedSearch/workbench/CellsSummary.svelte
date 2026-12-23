<script lang="ts">
  import { describeItems, lastKept } from './results.ts';
  import type { CellItem, ChatCell } from './types.ts';

  interface Props {
    cells: ChatCell[];
    /** The output loaded so far, by cell id. */
    items: Record<string, CellItem[]>;
    /** How many cells the conversation ran before these, so that the numbers carry on. */
    cellsBefore?: number;
    onopen?: () => void;
  }

  let { cells, items, cellsBefore = 0, onopen }: Props = $props();

  const produced = $derived(
    describeItems(cells.flatMap((cell) => (cell.change ? [] : (items[cell.cellId] ?? [])))),
  );
  const ran = $derived(`Ran ${cells.length} ${cells.length === 1 ? 'cell' : 'cells'}`);

  const failure = $derived.by(() => {
    const last = lastKept(cells);
    if (!last || last.outcome === 'SUCCEEDED') return '';
    const name = `Cell ${cellsBefore + cells.indexOf(last) + 1}`;
    if (last.outcome === 'TIMED_OUT') return `${name} hit the time limit and was stopped.`;
    const error = items[last.cellId]?.find((item) => item.kind === 'error');
    return error ? `${name} failed: ${error.ename}: ${error.evalue}` : `${name} failed.`;
  });
</script>

<button
  type="button"
  class="mt-2 flex w-full items-center justify-between gap-3 rounded-lg border border-surface-300-700 bg-surface-100-900 px-3 py-2 text-left text-sm hover:border-primary-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500"
  data-testid="workbench-summary"
  onclick={onopen}
>
  <span>{produced ? `${ran}: ${produced}` : ran}</span>
  <span class="shrink-0 font-semibold text-primary-600-400"
    >View results <span aria-hidden="true">→</span></span
  >
</button>
{#if failure}
  <p
    class="m-0 mt-1 line-clamp-2 px-3 text-sm break-words text-error-600-400"
    data-testid="workbench-summary-failure"
  >
    {failure}
  </p>
{/if}
