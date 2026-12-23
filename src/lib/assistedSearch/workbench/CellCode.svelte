<script lang="ts">
  import type CodeBlock from '#lib/ui/CodeBlock.svelte';

  interface Props {
    code: string;
    /** Loads the highlighter, which is too large to bring in for a chat that runs no code. */
    load?: () => Promise<{ default: typeof CodeBlock }>;
  }

  let { code, load = () => import('#lib/ui/CodeBlock.svelte') }: Props = $props();

  let Highlighted = $state.raw<typeof CodeBlock | undefined>();

  const source = $derived(code.trimEnd());
  const lines = $derived(source.split('\n').length);

  async function ontoggle(event: Event) {
    if (Highlighted || !(event.currentTarget as HTMLDetailsElement).open) return;
    try {
      Highlighted = (await load()).default;
    } catch {
      // The plain code stays, such as in a tab left open over a deploy.
    }
  }
</script>

<details class="text-sm" {ontoggle}>
  <summary class="cursor-pointer px-3 py-2">Code ({lines} {lines === 1 ? 'line' : 'lines'})</summary
  >
  <div class="cell-code" data-testid="workbench-cell-code">
    {#if Highlighted}
      <Highlighted code={source} lang="python" tone="light" />
    {:else}
      <pre class="overflow-x-auto px-3 pb-3 font-mono"><code>{source}</code></pre>
    {/if}
  </div>
</details>

<style>
  .cell-code :global(.shiki) {
    overflow-x: auto;
    padding: 0.75rem;
    border-radius: 0;
    font-family: monospace;
  }
</style>
