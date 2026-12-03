<script lang="ts">
  import Popover from '#lib/ui/popover/Popover.svelte';

  let open = $state(false);
</script>

<Popover bind:open>
  {#snippet trigger(props)}
    <button {...props} type="button">Details</button>
  {/snippet}
  Some details
</Popover>
<button type="button" onclick={() => (open = false)}>Close from outside</button>
