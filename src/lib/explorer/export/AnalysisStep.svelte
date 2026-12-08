<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    number: number;
    text: Snippet;
    children?: Snippet;
  }

  const { number, text, children }: Props = $props();
</script>

<section data-testid="analysis-step" class="w-full space-y-3 py-4">
  <div><b>STEP {number}:</b> {@render text()}</div>
  {@render children?.()}
</section>
