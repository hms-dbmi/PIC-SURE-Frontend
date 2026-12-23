<script lang="ts">
  import Button from '#lib/ui/Button.svelte';

  import type { AttachedPaper } from './types.ts';

  interface Props {
    paper?: AttachedPaper;
    error?: string;
    attaching: boolean;
    /** A turn is running, so nothing can be attached now. */
    busy: boolean;
    onattach: (file: File) => void;
  }

  let { paper, error, attaching, busy, onattach }: Props = $props();

  let picker: HTMLInputElement | undefined = $state();

  function onchange() {
    const file = picker?.files?.[0];
    if (file) onattach(file);
    // Or choosing the same file again would not count as a change.
    if (picker) picker.value = '';
  }
</script>

<div class="flex flex-wrap items-center gap-2 px-5 pt-2 text-sm">
  {#if paper}
    <p data-testid="workbench-paper">
      <i class="fas fa-file-pdf" aria-hidden="true"></i>
      <span class="font-semibold break-all">{paper.name}</span> · {paper.pages.toLocaleString(
        'en-US',
      )}
      {paper.pages === 1 ? 'page' : 'pages'}
      <span class="block text-xs text-surface-600-400"
        >{paper.figuresReadable ? '' : 'Only the text was read, not its figures. '}To use a
        different paper, start a new conversation.</span
      >
    </p>
  {:else}
    <Button
      variant="tonal-surface"
      size="sm"
      disabled={attaching || busy}
      onclick={() => picker?.click()}
      data-testid="workbench-paper-attach">Attach paper (PDF)</Button
    >
    <input
      bind:this={picker}
      type="file"
      accept="application/pdf,.pdf"
      aria-label="Paper to attach"
      hidden
      {onchange}
    />
  {/if}
  <!-- On the page before there is anything to say: a live region only announces what is added to it. -->
  <p role="status" class="text-surface-600-400">{attaching ? 'Reading the paper…' : ''}</p>
  {#if error}
    <p class="w-full text-xs text-error-600-400" role="alert" data-testid="workbench-paper-error">
      {error}
    </p>
  {/if}
</div>
