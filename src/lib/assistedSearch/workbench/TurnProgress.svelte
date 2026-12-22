<script lang="ts">
  import ChatMarkdown from '../components/ChatMarkdown.svelte';
  import type { ProgressCell, TurnProgress, WorkbenchCell as Cell } from './types.ts';
  import WorkbenchCell from './WorkbenchCell.svelte';

  let { progress }: { progress?: TurnProgress } = $props();

  // The output comes with the reply, so none is fetched here. A running cell has no id yet.
  const toCell = (cell: ProgressCell): Cell => ({
    cellId: cell.cellId ?? '',
    language: cell.language,
    code: cell.code,
    status: cell.status,
    outcome: cell.outcome,
    items: [],
  });
</script>

<div data-testid="workbench-turn-progress">
  <!-- On the page before the first update: a live region only announces what is added to it. The
       cells are outside it because each announces that it is running itself. -->
  <div aria-live="polite">
    {#each progress?.updates ?? [] as update, index (index)}
      <div class="mt-2 max-w-[72ch]">
        <ChatMarkdown text={update.text} data-testid="workbench-update" />
      </div>
    {/each}
  </div>
  {#each progress?.cells ?? [] as cell, index (index)}
    <WorkbenchCell cell={toCell(cell)} number={index + 1} />
  {/each}
</div>
