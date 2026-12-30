<script lang="ts">
  import { onMount, tick } from 'svelte';

  import AngleButton from '#lib/ui/AngleButton.svelte';
  import { buttonClass } from '#lib/ui/button.ts';
  import { filterState } from '#lib/query/filters.svelte.ts';
  import ConfirmDialog from '#lib/ui/dialog/ConfirmDialog.svelte';
  import TimedLoading, { type TimedMessage } from '#lib/ui/TimedLoading.svelte';

  import type { ChatSession } from '../chat.svelte.ts';
  import { assistedSearchEnabled } from '../enabled.ts';
  import ChatInput from './ChatInput.svelte';
  import ChatMessage from './ChatMessage.svelte';
  import NextStep from '../workbench/NextStep.svelte';
  import TurnProgress from '../workbench/TurnProgress.svelte';
  import PaperAttachButton from '../workbench/PaperAttachButton.svelte';
  import PaperAttachment from '../workbench/PaperAttachment.svelte';
  import WorkbenchActions from '../workbench/WorkbenchActions.svelte';

  let { session, workbench = false }: { session: ChatSession; workbench?: boolean } = $props();

  // The close button leaves the page when the panel hides, so focus moves to the toggle that
  // reopens it rather than falling back to the body.
  function close() {
    session.setOpen(false);
    document.querySelector<HTMLElement>('[data-testid="explorer-assistant-toggle"]')?.focus();
  }

  const LOADING_MESSAGES: TimedMessage[] = [
    { afterMs: 0, text: 'Thinking…' },
    { afterMs: 3000, text: 'Still working on it…' },
    { afterMs: 7000, text: 'Hang tight…' },
  ];

  // Shown once the request itself has given up and the stored answer is being checked for; no
  // action is needed from the researcher, so none is offered.
  const RECOVERING_MESSAGES: TimedMessage[] = [
    {
      afterMs: 0,
      text: 'This is taking longer than usual. The answer will show here when it is ready…',
    },
  ];

  // The service numbers no cells for the browser, so they are counted here, through the conversation.
  const cellsBefore = $derived.by(() => {
    let count = 0;
    return session.messages.map((message) => {
      const before = count;
      count += message.cells?.length ?? 0;
      return before;
    });
  });
  const cellsSoFar = $derived(
    (cellsBefore.at(-1) ?? 0) + (session.messages.at(-1)?.cells?.length ?? 0),
  );
  // 0 for none.
  const runningCell = $derived.by(() => {
    const at = session.progress?.cells.findLastIndex((cell) => cell.status === 'running') ?? -1;
    return workbench && at >= 0 ? cellsSoFar + at + 1 : 0;
  });
  const waitingMessages = $derived.by(() => {
    if (session.recovering) return RECOVERING_MESSAGES;
    return runningCell ? [{ afterMs: 0, text: `Running cell ${runningCell}…` }] : LOADING_MESSAGES;
  });

  const SUGGESTIONS = [
    'Which studies measure blood pressure?',
    'Find variables about smoking',
    'What can you help me with?',
  ];

  let switchNote = $derived(
    session.messages.length > 0 && assistedSearchEnabled(false) && assistedSearchEnabled(true),
  );

  let thread: HTMLElement | undefined = $state();
  let confirmNew = $state(false);

  // The panel follows the researcher's screen only while it is showing.
  onMount(() => session.watch());

  // Follows the newest message while the researcher is at the bottom. Scrolling up to reread
  // stops it, and it resumes once they scroll back down. Sending a message always jumps down.
  const NEAR_BOTTOM_PX = 24;
  const REPLY_MARGIN_PX = 8;
  let following = true;
  let wasPending = false;

  function onscroll() {
    if (!thread) return;
    following = thread.scrollHeight - thread.scrollTop - thread.clientHeight <= NEAR_BOTTOM_PX;
  }

  // Where the thread scrolls to for a message to start at its top.
  function topOf(message: Element, el: HTMLElement): number {
    const offset = message.getBoundingClientRect().top - el.getBoundingClientRect().top;
    return Math.max(el.scrollTop + offset - REPLY_MARGIN_PX, 0);
  }

  $effect(() => {
    const pending = session.pending;
    void session.progress;
    const last = session.messages.at(-1)?.role;
    // The researcher's message stays last for the whole turn, so only the turn starting counts.
    if (pending && !wasPending && last === 'user') following = true;
    // A reply can be longer than the panel, and is read from its start.
    const replied = !pending && wasPending && last === 'assistant';
    // The reply is in the thread a moment before the turn ends; wait for that rather than jump twice.
    const ending = pending && wasPending && last === 'assistant';
    wasPending = pending;
    if (!following || ending) return;
    tick().then(() => {
      if (!following || !thread) return;
      const reply = replied && thread.querySelector('[role="log"]')?.lastElementChild;
      thread.scrollTo({ top: reply ? topOf(reply, thread) : thread.scrollHeight });
    });
  });

  // The button goes with the turn it starts, so the keyboard moves to the message box.
  function carryOn() {
    void session.send('continue');
    form?.querySelector('textarea')?.focus();
  }

  function writeReport() {
    void session.send('Write a draft report of this analysis.');
    form?.querySelector('textarea')?.focus();
  }

  // What can follow the last reply, offered by the message box. Without a report to offer, Continue
  // stays under the reply.
  const idle = $derived(!session.pending && !session.attaching);
  const nextReport = $derived(workbench && idle ? session.reportState : undefined);

  let form: HTMLElement | undefined = $state();
  let openButton: HTMLElement | undefined = $state();
  let back: HTMLElement | undefined = $state();

  // The layout changes around the same thread, so it is put back at the start of a reply: the one
  // asked for, or the last.
  function showReply(id?: string) {
    if (!thread) return;
    const replies = [...thread.querySelectorAll<HTMLElement>('[data-message]')];
    const reply = replies.find((el) => el.dataset.message === id) ?? replies.at(-1);
    if (reply && !session.pending) thread.scrollTo({ top: topOf(reply, thread) });
    else thread.scrollTo({ top: thread.scrollHeight });
  }

  // The control that was used leaves the page with its layout, so focus moves to its counterpart.
  async function openWorkspace(id?: string) {
    session.openWorkspace();
    await tick();
    showReply(id);
    back?.querySelector('button')?.focus();
  }

  async function closeWorkspace() {
    session.closeWorkspace();
    await tick();
    showReply();
    openButton?.focus();
  }

  const OPEN_LABELS = { ready: 'Results ready', attention: 'Needs a look' };
  const OPEN_COLORS = {
    ready: buttonClass('filled', 'none'),
    attention: buttonClass('filled-warning', 'none'),
  };

  // The page these are on is hidden, and the assistant can change them.
  const filterCount = $derived(filterState.all.length);

  // A line of text wider than this is hard to read back from.
  const column = $derived(session.workspace ? 'mx-auto w-full' : '');

  const ghost =
    'rounded-md px-2 py-1.5 text-sm hover:bg-surface-100-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500';
</script>

{#snippet newConversation()}
  <button
    type="button"
    class="{ghost} disabled:opacity-50 disabled:hover:bg-transparent"
    data-testid="explorer-assistant-new"
    disabled={!session.messages.length && !session.paper}
    onclick={() => (confirmNew = true)}>New conversation</button
  >
{/snippet}

{#snippet workbenchActions(controls: boolean)}
  <WorkbenchActions
    conversationId={session.conversationId}
    open={session.workbenchOpen}
    closed={session.workbenchClosed}
    busy={session.pending}
    onclosed={() => session.markWorkbenchClosed()}
    {controls}
  />
{/snippet}

<section
  class="flex flex-col overflow-hidden {session.workspace
    ? 'h-full'
    : 'rounded-container border border-surface-300-700 bg-surface-50-950'}"
  aria-label="Search assistant"
  data-testid="explorer-assistant-window"
>
  <header
    class="flex flex-none items-center justify-between gap-2 border-b border-surface-200-800 pr-3 pl-4 {session.workspace
      ? 'flex-wrap py-1'
      : 'py-2'}"
  >
    <div class="flex items-center gap-3">
      {#if session.workspace}
        <div bind:this={back}>
          <AngleButton data-testid="explorer-assistant-back" onclick={closeWorkspace}
            >Back to search{#if filterCount}&nbsp;· {filterCount}
              {filterCount === 1 ? 'filter' : 'filters'}{/if}</AngleButton
          >
        </div>
      {/if}
      <h2 class="flex items-center gap-2 text-sm font-semibold">
        <i class="fas fa-wand-magic-sparkles text-primary-500" aria-hidden="true"></i>
        Assistant
      </h2>
    </div>
    <div class="flex flex-wrap items-center justify-end gap-1">
      {#if session.workspace}
        {#if workbench}{@render workbenchActions(true)}{/if}
        {@render newConversation()}
      {:else}
        {@render newConversation()}
        <button
          bind:this={openButton}
          type="button"
          class="{session.newResults
            ? `rounded-md px-2 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 glow ${OPEN_COLORS[session.newResults]}`
            : ghost} min-w-[8.5rem]"
          data-testid="explorer-assistant-open-workspace"
          aria-label={session.newResults && `${OPEN_LABELS[session.newResults]}, open workspace`}
          title="Give the assistant the whole page"
          onclick={() => openWorkspace()}
          >{#if session.newResults}<i class="fas fa-circle text-[0.5rem]" aria-hidden="true"></i>
            {OPEN_LABELS[session.newResults]}{:else}Open workspace{/if}</button
        >
        <button
          type="button"
          class="{ghost} size-[30px] !p-0 text-lg leading-none"
          data-testid="explorer-assistant-close"
          aria-label="Hide the assistant"
          title="Hide the assistant"
          onclick={close}>×</button
        >
      {/if}
    </div>
  </header>
  <div
    bind:this={thread}
    class="overflow-y-auto px-5 pt-4 pb-2 {session.workspace ? 'min-h-0 flex-1' : 'max-h-[220px]'}"
    data-testid="explorer-assistant-thread"
    {onscroll}
  >
    <div class="flex flex-col {column}">
      {#if session.messages.length === 0}
        <div class="flex flex-col gap-3 pb-2">
          <p class="m-0 text-surface-700-300">
            Ask about variables, studies, or your cohort. I can add and edit filters for you.
          </p>
          <div class="flex flex-wrap gap-2">
            {#each SUGGESTIONS as suggestion (suggestion)}
              <button
                type="button"
                class="rounded-full border border-surface-300-700 bg-surface-100-900 px-3 py-1.5 text-sm text-primary-600-400 hover:bg-primary-50-950 disabled:opacity-50"
                data-testid="explorer-assistant-suggestion"
                disabled={session.attaching}
                onclick={() => session.send(suggestion)}>{suggestion}</button
              >
            {/each}
          </div>
        </div>
      {/if}
      <!-- Only the messages are announced. The status under the box is its own live region, so the two
         never read each other out. -->
      <!-- A failed reply shares its requestId with the user message it answers, hence the role in the key. -->
      <div class="flex flex-col" role="log" aria-live="polite" aria-label="Conversation">
        {#each session.messages as message, i (`${message.id}-${message.role}`)}
          <ChatMessage
            {message}
            startsExchange={i > 0 && message.role === 'user'}
            undoState={message.role === 'assistant' ? session.undoState(message.id) : 'locked'}
            onundo={() => session.undo(message.id)}
            onredo={() => session.redo(message.id)}
            cellsBefore={cellsBefore[i]}
            compact={!session.workspace}
            onopen={() => openWorkspace(message.id)}
            oncontinue={i === session.messages.length - 1 && idle && !nextReport
              ? carryOn
              : undefined}
          />
        {/each}
      </div>
      {#if session.pending && workbench}
        <TurnProgress
          progress={session.progress}
          cellsBefore={cellsSoFar}
          compact={!session.workspace}
        />
      {/if}
    </div>
  </div>
  <div
    bind:this={form}
    class="flex-none {session.workspace ? 'border-t border-surface-200-800' : ''}"
  >
    <div class={column}>
      {#if switchNote}
        <p
          class="m-0 px-5 pt-1 pb-1 text-xs text-surface-600-400"
          data-testid="explorer-assistant-switch-note"
        >
          Switching between Explore and Discover starts a new conversation.{#if workbench}
            Download your analysis code first if you want to keep it.
          {/if}
        </p>
      {/if}
      {#if workbench}
        {#if !session.workspace}
          <div class="px-3">{@render workbenchActions(false)}</div>
        {/if}
        <PaperAttachment paper={session.paper} error={session.paperError} />
        {#if nextReport}
          <NextStep
            conversationId={session.conversationId}
            report={nextReport}
            unfinished={session.messages.at(-1)?.unfinished ?? false}
            oncontinue={carryOn}
            onreport={writeReport}
          />
        {/if}
      {/if}
      <ChatInput
        pending={session.pending}
        held={session.attaching}
        onsend={(text) => session.send(text)}
        onstop={() => session.stop()}
      >
        {#snippet lead()}
          {#if workbench && !session.paper}
            <PaperAttachButton
              disabled={session.attaching || session.pending}
              onattach={(file) => session.attachPaper(file)}
            />
          {/if}
        {/snippet}
        {#snippet status()}
          {#if session.pending}
            <div data-testid="explorer-assistant-thinking">
              <TimedLoading size="micro" messages={waitingMessages} />
            </div>
          {:else if workbench}
            <!-- Here before a paper is read: a live region only announces what is added to it. -->
            <p role="status" class="m-0" data-testid="explorer-assistant-input-status">
              {session.attaching ? 'Reading the paper…' : ''}
            </p>
          {/if}
        {/snippet}
      </ChatInput>
    </div>
  </div>
</section>

<ConfirmDialog
  bind:open={confirmNew}
  title="New conversation"
  confirmLabel="Start new"
  onconfirm={() => session.reset()}
>
  <p>Start a new conversation? Your filters stay as they are.</p>
</ConfirmDialog>

<style>
  @media (prefers-reduced-motion: no-preference) {
    .glow {
      animation: glow 1.1s ease-out 3;
    }
  }
  @keyframes glow {
    from {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--color-primary-500) 60%, transparent);
    }
    to {
      box-shadow: 0 0 0 12px transparent;
    }
  }
</style>
