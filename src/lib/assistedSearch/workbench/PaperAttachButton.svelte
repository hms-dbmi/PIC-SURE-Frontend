<script lang="ts">
  import Button from '#lib/ui/Button.svelte';

  let { disabled, onattach }: { disabled: boolean; onattach: (file: File) => void } = $props();

  let picker: HTMLInputElement | undefined = $state();

  function onchange() {
    const file = picker?.files?.[0];
    if (file) onattach(file);
    // Or choosing the same file again would not count as a change.
    if (picker) picker.value = '';
  }
</script>

<Button
  variant="none"
  size="none"
  class="size-9 shrink-0 rounded-full hover:bg-surface-100-900 focus-visible:outline-2 focus-visible:outline-primary-500 disabled:opacity-50"
  aria-label="Attach paper (PDF)"
  title="Attach paper (PDF)"
  {disabled}
  onclick={() => picker?.click()}
  data-testid="workbench-paper-attach"
>
  <i class="fas fa-paperclip" aria-hidden="true"></i>
</Button>
<input
  bind:this={picker}
  type="file"
  accept="application/pdf,.pdf"
  aria-label="Paper to attach"
  hidden
  {onchange}
/>
