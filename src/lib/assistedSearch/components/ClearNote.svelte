<script lang="ts">
  import { exploreMode } from '#lib/explorer/index.ts';

  import { assistedSearchEnabled } from '../enabled.ts';
  import { chat } from '../session.ts';

  let show = $derived(
    assistedSearchEnabled(exploreMode() === 'discover') && chat.messages.length > 0,
  );
</script>

<!-- Clearing every filter starts the assistant over too. -->
{#if show}
  <p class="mt-2" data-testid="results-reset-assistant-note">
    This will also clear your conversation with the search assistant.
  </p>
{/if}
