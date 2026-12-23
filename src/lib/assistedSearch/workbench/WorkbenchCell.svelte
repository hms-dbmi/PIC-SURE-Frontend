<script lang="ts">
  import Button from '#lib/ui/Button.svelte';
  import AnsiText from './AnsiText.svelte';
  import CellCode from './CellCode.svelte';
  import { describeItems, isWarning, warningLabel } from './results.ts';
  import type { CellItem, WorkbenchCell } from './types.ts';

  interface Props {
    cell: WorkbenchCell;
    pageSize?: number;
    /** Counting from 1. */
    number?: number;
    /** The `number` of the cell that replaced this one. */
    replacedBy?: number;
  }

  let { cell, pageSize = 10, number, replacedBy }: Props = $props();

  const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

  const isBase64 = (value: string) => BASE64.test(value);
  const show = (value: unknown) => (value === null || value === undefined ? '' : String(value));

  let pages = $state<Record<number, number>>({});
  const pageOf = (index: number) => pages[index] ?? 0;
  const turn = (index: number, by: number) => (pages[index] = pageOf(index) + by);

  const warnings = $derived(
    cell.items.flatMap((item) => (item.kind === 'text' && isWarning(item) ? [item.text] : [])),
  );
  const errors = $derived(cell.items.filter((item) => item.kind === 'error'));
  const outputs = $derived(cell.items.filter((item) => item.kind !== 'error' && !isWarning(item)));

  const isNumeric = (item: Extract<CellItem, { kind: 'table' }>, column: number) => {
    const values = item.rows.map((row) => row[column]).filter((v) => v !== null && v !== undefined);
    return values.length > 0 && values.every((value) => typeof value === 'number');
  };

  const changeText = $derived(
    cell.change?.kind === 'replaced'
      ? replacedBy
        ? `Replaced by cell ${replacedBy}`
        : 'Replaced by a later cell'
      : cell.change?.kind === 'dropped'
        ? 'Dropped'
        : '',
  );

  function tableNote(item: Extract<CellItem, { kind: 'table' }>): string {
    if (!item.truncated) return '';
    return `Showing ${item.rows.length.toLocaleString('en-US')} of ${item.totalRows.toLocaleString('en-US')} rows.`;
  }
</script>

<section
  class="my-3 overflow-hidden rounded-container border border-surface-300-700 {cell.change
    ? 'opacity-70'
    : ''}"
  data-testid="workbench-cell"
>
  <header class="flex items-center gap-2 border-b border-surface-300-700 px-3 py-1 text-sm">
    {#if number}
      <span class="font-semibold" data-testid="workbench-cell-number">Cell {number}</span>
    {/if}
    <span class="font-mono" data-testid="workbench-cell-language">{cell.language}</span>
    {#if changeText}
      <span class="rounded bg-surface-200-800 px-2 text-xs" data-testid="workbench-change"
        >{changeText}</span
      >
    {/if}
  </header>

  <CellCode code={cell.code} />

  {#if cell.status === 'running'}
    <p class="m-0 px-3 py-2 text-sm" data-testid="workbench-progress">Running…</p>
  {/if}

  {#if cell.closed}
    <p class="m-0 px-3 py-2 text-sm" data-testid="workbench-closed">
      This session is closed. Its results no longer open.
    </p>
  {:else if cell.unavailable}
    <p class="m-0 px-3 py-2 text-sm" data-testid="workbench-unavailable">
      This result is no longer available.
    </p>
  {:else}
    {#if outputs.length}
      <details
        open
        class="border-t border-surface-300-700 bg-surface-100-900 text-sm"
        data-testid="workbench-output"
      >
        <summary class="cursor-pointer px-3 py-2">Output: {describeItems(outputs)}</summary>
        <div class="flex flex-wrap items-start gap-x-4">
          {#each outputs as item, index (index)}
            <!-- A table and a figure share a row when both fit. -->
            <div
              class="max-w-full min-w-0 px-3 pb-3 {item.kind === 'table' || item.kind === 'figure'
                ? ''
                : 'w-full'}"
            >
              {#if item.kind === 'text'}
                <pre class="overflow-x-auto whitespace-pre" data-testid="workbench-text"><AnsiText
                    text={item.text}
                  /></pre>
              {:else if item.kind === 'table'}
                {@render table(item, index)}
              {:else if item.kind === 'figure'}
                {#if isBase64(item.png)}
                  <img
                    class="max-w-full"
                    src={`data:image/png;base64,${item.png}`}
                    alt={item.alt ?? 'Figure produced by the analysis'}
                  />
                {:else}
                  <p class="m-0" data-testid="workbench-withheld">
                    A figure was withheld because it could not be shown safely.
                  </p>
                {/if}
              {:else if item.kind === 'withheld'}
                <p class="m-0" data-testid="workbench-withheld">
                  An item was withheld. {item.reason}
                </p>
              {/if}
            </div>
          {/each}
        </div>
      </details>
    {/if}
    {#if warnings.length}
      <details
        class="border-t border-surface-300-700 bg-warning-50-950 text-sm"
        data-testid="workbench-warnings"
      >
        <summary class="cursor-pointer px-3 py-2">{warningLabel(warnings.join('\n'))}</summary>
        <pre class="overflow-x-auto whitespace-pre-wrap px-3 pb-3"><AnsiText
            text={warnings.join('\n')}
          /></pre>
      </details>
    {/if}
    {#each errors as item, index (index)}
      <div class="border-t border-surface-300-700 px-3 py-2 text-sm" data-testid="workbench-error">
        <p class="m-0 font-semibold text-error-600-400">{item.ename}: {item.evalue}</p>
        {#if item.traceback.length}
          <details>
            <summary class="cursor-pointer">Traceback</summary>
            <pre class="overflow-x-auto whitespace-pre"><AnsiText
                text={item.traceback.join('\n')}
              /></pre>
          </details>
        {/if}
      </div>
    {/each}
  {/if}

  {#if cell.outcome === 'TIMED_OUT'}
    <p
      class="m-0 border-t border-surface-300-700 px-3 py-2 text-sm"
      data-testid="workbench-timeout"
    >
      This cell hit the time limit and was stopped.
    </p>
  {/if}
</section>

{#snippet table(item: Extract<CellItem, { kind: 'table' }>, index: number)}
  {@const start = pageOf(index) * pageSize}
  {@const last = Math.max(Math.ceil(item.rows.length / pageSize) - 1, 0)}
  {@const numeric = item.columns.map((_, column) => isNumeric(item, column))}
  <div class="overflow-x-auto">
    <table class="cell-table" data-testid="workbench-table">
      <thead>
        <tr>
          {#each item.columns as column, c (c)}
            <th class={numeric[c] ? 'text-right' : 'text-left'}>{column.name}</th>
          {/each}
        </tr>
      </thead>
      <tbody>
        {#each item.rows.slice(start, start + pageSize) as row, r (start + r)}
          <tr data-testid="workbench-table-row">
            {#each row as value, c (c)}
              <td class={numeric[c] ? 'text-right' : 'text-left'}>{show(value)}</td>
            {/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  {#if tableNote(item)}
    <p class="m-0 mt-1 text-xs" data-testid="workbench-table-note">{tableNote(item)}</p>
  {/if}
  {#if item.rows.length > pageSize}
    <nav class="mt-2 flex w-fit items-center gap-2" aria-label="Table pages">
      <Button
        variant="tonal-surface"
        size="sm"
        disabled={pageOf(index) === 0}
        onclick={() => turn(index, -1)}
        data-testid="workbench-table-prev">Previous</Button
      >
      <span>Page {pageOf(index) + 1} of {last + 1}</span>
      <Button
        variant="tonal-surface"
        size="sm"
        disabled={pageOf(index) >= last}
        onclick={() => turn(index, 1)}
        data-testid="workbench-table-next">Next</Button
      >
    </nav>
  {/if}
{/snippet}

<style>
  .cell-table {
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
  }
  .cell-table th,
  .cell-table td {
    padding: 0.25rem 0.75rem;
  }
  .cell-table th {
    font-weight: 600;
    border-bottom: 1px solid var(--color-surface-500);
  }
  .cell-table tbody tr:nth-child(even) {
    background: light-dark(var(--color-surface-200), var(--color-surface-800));
  }
</style>
