<script lang="ts">
  import type { Snippet } from 'svelte';

  import Button from '#lib/ui/Button.svelte';

  interface Props {
    pending: boolean;
    /** Holds a message back without a turn to stop, such as while a paper is being read. */
    held?: boolean;
    onsend: (text: string) => void;
    onstop: () => void;
    /** Beside the box, on its left. */
    lead?: Snippet;
    /** What is going on meanwhile, under the box on its left. Brings its own live region. */
    status?: Snippet;
  }

  let { pending, held = false, onsend, onstop, lead, status }: Props = $props();

  const focusRing =
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500';

  let text = $state('');
  let box: HTMLTextAreaElement | undefined = $state();
  let width: number | undefined = $state();

  // Grows with the draft up to the CSS max-height, then scrolls.
  $effect(() => {
    void text;
    // Lines wrap differently in the workspace.
    void width;
    if (!box) return;
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight}px`;
  });

  function submit() {
    const message = text.trim();
    if (!message || pending || held) return;
    onsend(message);
    text = '';
    // Send disables while the turn runs, which would drop focus to the page.
    box?.focus();
  }

  function stop() {
    onstop();
    // Stop disappears with the turn; keep the keyboard where the next message is typed.
    box?.focus();
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  }
</script>

<form
  class="px-3 pt-3 pb-3"
  onsubmit={(e) => {
    e.preventDefault();
    submit();
  }}
>
  <!-- One frame around the box and its buttons. The buttons keep their size at the bottom while the
    box grows with the draft. -->
  <div class="chat-frame flex items-end gap-1" data-testid="explorer-assistant-frame">
    {@render lead?.()}
    <textarea
      bind:this={box}
      bind:clientWidth={width}
      class="chat-box min-w-0 flex-1"
      rows="1"
      maxlength="4000"
      autocomplete="off"
      placeholder="Ask the assistant…"
      aria-label="Message the search assistant"
      aria-describedby="explorer-assistant-input-hint"
      data-testid="explorer-assistant-input"
      bind:value={text}
      {onkeydown}></textarea>
    {#if pending}
      <Button
        variant="tint-error"
        size="none"
        class="h-9 shrink-0 rounded-full px-4 {focusRing}"
        title="Stop waiting for the reply"
        data-testid="explorer-assistant-stop"
        onclick={stop}>Stop</Button
      >
    {/if}
    <Button
      type="submit"
      size="none"
      class="flex h-9 shrink-0 items-center gap-2 rounded-full px-4 disabled:opacity-50 {focusRing}"
      title="Send (Enter)"
      data-testid="explorer-assistant-send"
      disabled={pending || held || !text.trim()}
    >
      <i class="fas fa-paper-plane" aria-hidden="true"></i> Send
    </Button>
  </div>
  <!-- As tall as the spinner, so the box does not move when a status comes and goes. -->
  <div
    class="mt-1 flex min-h-6 flex-wrap items-center justify-between gap-x-4 px-1 text-xs text-surface-600-400"
  >
    {@render status?.()}
    <p id="explorer-assistant-input-hint" class="m-0 ml-auto">
      Enter to send · Shift+Enter for new line
    </p>
  </div>
</form>

<style>
  .chat-frame {
    padding: 0.25rem;
    /* Half the height of one line, so a short draft sits in a pill and a long one in a soft box. */
    border-radius: 1.4375rem;
    border: 1px solid var(--color-surface-400-600);
    background-color: var(--input-bg-color);
  }
  .chat-frame:has(textarea:focus-visible) {
    outline: 2px solid var(--color-primary-500);
    outline-offset: 1px;
  }
  .chat-box {
    padding: 0.375rem 0.75rem;
    line-height: 1.5rem;
    border: 0;
    background: transparent;
    outline: none;
    box-shadow: none;
    /* It sizes itself. A long paste scrolls inside the box rather than pushing the page away. */
    resize: none;
    max-height: 10rem;
    overflow-y: auto;
  }
</style>
