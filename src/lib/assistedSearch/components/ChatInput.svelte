<script lang="ts">
  import Button from '#lib/ui/Button.svelte';

  interface Props {
    pending: boolean;
    /** Holds a message back without a turn to stop, such as while a paper is being read. */
    held?: boolean;
    onsend: (text: string) => void;
    onstop: () => void;
  }

  let { pending, held = false, onsend, onstop }: Props = $props();

  const focusRing =
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500';

  let text = $state('');
  let box: HTMLTextAreaElement | undefined = $state();

  // Grows with the draft up to the CSS max-height, then scrolls.
  $effect(() => {
    void text;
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
  class="px-3 pb-3 pt-2"
  onsubmit={(e) => {
    e.preventDefault();
    submit();
  }}
>
  <!-- Styled like the search box: a rounded field joined to a filled button on its right. -->
  <div class="flex items-stretch">
    <textarea
      bind:this={box}
      class="chat-box w-full {focusRing}"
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
        class="px-4 {focusRing}"
        title="Stop waiting for the reply"
        data-testid="explorer-assistant-stop"
        onclick={stop}>Stop</Button
      >
    {/if}
    <Button
      type="submit"
      class="w-32 justify-start chat-button disabled:opacity-50 {focusRing}"
      title="Send (Enter)"
      data-testid="explorer-assistant-send"
      disabled={pending || held || !text.trim()}
    >
      <i class="fas fa-paper-plane" aria-hidden="true"></i> Send
    </Button>
  </div>
  <p id="explorer-assistant-input-hint" class="m-1 text-right text-xs text-surface-600-400">
    Enter to send · Shift+Enter for new line
  </p>
</form>

<style>
  .chat-box {
    /* A fixed radius: a pill radius grows with the box and clips the text of a long draft. */
    border-radius: 1.25rem;
    border-top-right-radius: 0;
    border-bottom-right-radius: 0;
    /* A long paste scrolls inside the box rather than pushing the search and facets away. */
    max-height: 10rem;
    overflow-y: auto;
  }
  /* The class sits on the Button component, which scoped styles don't reach. */
  :global(.chat-button) {
    border-top-left-radius: 0;
    border-bottom-left-radius: 0;
    border-top-right-radius: 1.25rem;
    border-bottom-right-radius: 1.25rem;
    padding-right: 1rem;
    padding-left: 0.75rem;
  }
</style>
