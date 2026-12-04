<script lang="ts">
  import { onMount } from 'svelte';

  import { exploreMode } from '#lib/explorer/index.ts';

  import { assistedSearchEnabled } from '../enabled.ts';
  import { chat } from '../session.ts';
  import ChatToggleButton from './ChatToggleButton.svelte';

  interface Props {
    /** Sets the search the way a typed one is set, so the box and the URL follow. */
    applySearch: (term: string) => void;
  }

  let { applySearch }: Props = $props();

  let enabled = $derived(assistedSearchEnabled(exploreMode() === 'discover'));

  onMount(() => {
    // A search the assistant sets, or undoes, goes in the URL like a typed one.
    chat.onapply = (parts) => {
      if (parts.search !== undefined) applySearch(parts.search);
    };
    if (enabled) chat.restore();
    return () => {
      chat.onapply = undefined;
    };
  });
</script>

{#if enabled}
  <ChatToggleButton open={chat.open} ontoggle={() => chat.setOpen(!chat.open)} />
{/if}
