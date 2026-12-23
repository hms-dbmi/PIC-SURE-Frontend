<script lang="ts">
  import type { AttachedPaper } from './types.ts';

  interface Props {
    paper?: AttachedPaper;
    error?: string;
  }

  let { paper, error }: Props = $props();
</script>

{#if paper || error}
  <div class="flex flex-wrap items-center gap-2 px-5 pt-2 text-sm">
    {#if paper}
      <p class="m-0" data-testid="workbench-paper">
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
    {/if}
    {#if error}
      <p
        class="m-0 w-full text-xs text-error-600-400"
        role="alert"
        data-testid="workbench-paper-error"
      >
        {error}
      </p>
    {/if}
  </div>
{/if}
