<script lang="ts">
  import CopyButton from '#lib/ui/CopyButton.svelte';
  import { createLog, log } from '#lib/telemetry/logger.ts';
  import type { UndoState } from '../chat.svelte.ts';
  import ChatMarkdown from './ChatMarkdown.svelte';
  import WorkbenchCells from '../workbench/WorkbenchCells.svelte';
  import type { ChatMessage, ScreenPart } from '../model/types.ts';

  interface Props {
    message: ChatMessage;
    /** True when this user message opens a new exchange, which gets more space above it. */
    startsExchange?: boolean;
    undoState?: UndoState;
    onundo?: () => void;
    onredo?: () => void;
  }

  let {
    message,
    startsExchange = false,
    undoState = 'locked',
    onundo = () => {},
    onredo = () => {},
  }: Props = $props();

  const PART_LABELS: Record<ScreenPart, string> = {
    query: 'filters and variables',
    facets: 'facets',
    search: 'search',
  };

  const plural = (n: number, word: string) =>
    `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
  const isUser = $derived(message.role === 'user');
  const changedText = $derived(
    message.changed?.length
      ? `Updated ${message.changed.map((p) => PART_LABELS[p]).join(', ')}`
      : '',
  );
  const linkClass = 'underline text-primary-600-400 disabled:no-underline disabled:opacity-50';
</script>

{#if isUser}
  <div
    class="flex justify-end {startsExchange ? 'mt-3.5' : 'mt-0.5'}"
    data-testid="explorer-assistant-message-user"
  >
    <p
      class="max-w-[70%] whitespace-pre-wrap break-words rounded-[14px_14px_4px_14px] bg-primary-100-900 px-3.5 py-2 leading-snug"
    >
      {message.text}
    </p>
  </div>
{:else if !message.loading}
  <!-- A restored reply is not shown until the service has returned it. -->
  <div class="group mt-2 max-w-[72ch]" data-testid="explorer-assistant-message-assistant">
    {#each message.updates ?? [] as update, index (index)}
      <div class="mb-2">
        <ChatMarkdown text={update.text} data-testid="workbench-update" />
      </div>
    {/each}
    {#if message.failed || message.unloaded}
      <p
        class="rounded-container border border-error-500 bg-error-50 px-3 py-2"
        data-testid="explorer-assistant-message-text"
      >
        {message.text}
      </p>
    {:else}
      <div class="flex items-end gap-1">
        <ChatMarkdown text={message.text} data-testid="explorer-assistant-message-text" />
        <div
          class="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
        >
          <CopyButton
            itemToCopy={message.text}
            useIcon
            triggerTitle="Copy this reply"
            data-testid="explorer-assistant-copy"
            oncopy={() => log(createLog('CHAT', 'chat.copy'))}
          />
        </div>
      </div>
    {/if}
    {#each message.cohortLoads ?? [] as load, index (index)}
      <p class="mt-2 text-sm" data-testid="workbench-cohort-load">
        Loaded {plural(load.rows, 'row')} and {plural(load.columns, 'column')}.
      </p>
    {/each}
    {#if message.cells?.length}
      <WorkbenchCells cells={message.cells} closed={message.sessionClosed} />
    {/if}
    {#if message.notice}
      <p class="mt-2 text-sm italic" data-testid="explorer-assistant-notice">
        {message.notice}
      </p>
    {/if}
    {#if message.applyFailed}
      <p class="mt-2 text-sm" data-testid="explorer-assistant-apply-failed">
        The suggested changes could not be put on your screen.
      </p>
    {/if}
    {#if changedText}
      <div
        class="mt-2 flex items-center gap-3 rounded-lg border px-3 py-2 text-sm border-surface-300-700 bg-surface-100-900 {message.undone
          ? 'opacity-70'
          : ''}"
      >
        <span
          class="font-semibold text-primary-600-400 {message.undone ? 'line-through' : ''}"
          data-testid="explorer-assistant-changed">{changedText}</span
        >
        {#if message.undone}
          <span class="sr-only" data-testid="explorer-assistant-undone">Undone</span>
        {/if}
        <button
          type="button"
          class="{linkClass} ml-auto focus-visible:outline-2 focus-visible:outline-primary-500"
          data-testid={message.undone ? 'explorer-assistant-redo' : 'explorer-assistant-undo'}
          disabled={undoState === 'locked'}
          title={undoState === 'locked' ? 'Disabled after you changed the screen' : undefined}
          onclick={message.undone ? onredo : onundo}>{message.undone ? 'Redo' : 'Undo'}</button
        >
      </div>
    {/if}
  </div>
{/if}
