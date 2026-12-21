<script lang="ts">
  import Button from '#lib/ui/Button.svelte';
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

  // eslint-disable-next-line no-control-regex
  const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
  const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

  const stripAnsi = (line: string) => line.replace(ANSI, '');
  const isBase64 = (value: string) => BASE64.test(value);
  const show = (value: unknown) => (value === null || value === undefined ? '' : String(value));

  let pages = $state<Record<number, number>>({});
  const pageOf = (index: number) => pages[index] ?? 0;
  const turn = (index: number, by: number) => (pages[index] = pageOf(index) + by);

  const lines = $derived(cell.code.trimEnd().split('\n').length);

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
  class="my-2 rounded-container border border-surface-300-700 {cell.change ? 'opacity-70' : ''}"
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

  <details class="px-3 py-2 text-sm">
    <summary class="cursor-pointer">Code ({lines} {lines === 1 ? 'line' : 'lines'})</summary>
    <pre class="mt-1 overflow-x-auto font-mono" data-testid="workbench-cell-code"><code
        >{cell.code}</code
      ></pre>
  </details>

  {#if cell.status === 'running'}
    <p class="px-3 py-2 text-sm" role="status" data-testid="workbench-progress">Running…</p>
  {/if}

  {#if cell.closed}
    <p class="px-3 py-2 text-sm" data-testid="workbench-closed">
      This session is closed. Its results no longer open.
    </p>
  {:else if cell.unavailable}
    <p class="px-3 py-2 text-sm" data-testid="workbench-unavailable">
      This result is no longer available.
    </p>
  {:else}
    {#each cell.items as item, index (index)}
      <div class="border-t border-surface-300-700 px-3 py-2">
        {#if item.kind === 'text'}
          <pre
            class="overflow-x-auto whitespace-pre-wrap text-sm"
            data-testid="workbench-text">{item.text}</pre>
        {:else if item.kind === 'table'}
          {@const start = pageOf(index) * pageSize}
          {@const last = Math.max(Math.ceil(item.rows.length / pageSize) - 1, 0)}
          <div class="overflow-x-auto">
            <table class="table text-sm" data-testid="workbench-table">
              <thead>
                <tr>
                  {#each item.columns as column (column.name)}
                    <th>{column.name}</th>
                  {/each}
                </tr>
              </thead>
              <tbody>
                {#each item.rows.slice(start, start + pageSize) as row, r (start + r)}
                  <tr data-testid="workbench-table-row">
                    {#each row as value, c (c)}
                      <td>{show(value)}</td>
                    {/each}
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
          {#if tableNote(item)}
            <p class="text-xs" data-testid="workbench-table-note">{tableNote(item)}</p>
          {/if}
          {#if item.rows.length > pageSize}
            <nav class="flex items-center gap-2 text-sm" aria-label="Table pages">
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
        {:else if item.kind === 'figure'}
          {#if isBase64(item.png)}
            <img
              class="max-w-full"
              src={`data:image/png;base64,${item.png}`}
              alt={item.alt ?? 'Figure produced by the analysis'}
            />
          {:else}
            <p class="text-sm" data-testid="workbench-withheld">
              A figure was withheld because it could not be shown safely.
            </p>
          {/if}
        {:else if item.kind === 'error'}
          <div class="text-sm text-error-600-400" data-testid="workbench-error">
            <p class="font-semibold">{item.ename}: {item.evalue}</p>
            {#if item.traceback.length}
              <details>
                <summary class="cursor-pointer">Traceback</summary>
                <pre class="overflow-x-auto whitespace-pre-wrap">{item.traceback
                    .map(stripAnsi)
                    .join('\n')}</pre>
              </details>
            {/if}
          </div>
        {:else if item.kind === 'withheld'}
          <p class="text-sm" data-testid="workbench-withheld">
            An item was withheld. {item.reason}
          </p>
        {/if}
      </div>
    {/each}
  {/if}

  {#if cell.outcome === 'TIMED_OUT'}
    <p class="border-t border-surface-300-700 px-3 py-2 text-sm" data-testid="workbench-timeout">
      This cell hit the time limit and was stopped.
    </p>
  {/if}
</section>
