<script lang="ts">
  import Popover, { type TriggerType } from '#lib/ui/popover/Popover.svelte';

  let { triggerTypes = ['click'] }: { triggerTypes?: TriggerType[] } = $props();
  let open = $state(false);
</script>

<Popover bind:open {triggerTypes}>
  {#snippet trigger(props)}
    <button {...props} type="button">Details</button>
  {/snippet}
  Some details
</Popover>
<button type="button" onclick={() => (open = false)}>Close from outside</button>
