<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    number: number;
    /** The step's instruction, after "STEP n:". */
    text: Snippet;
    children?: Snippet;
  }

  const { number, text, children }: Props = $props();
</script>

<section data-testid="analysis-step" class="w-full space-y-3 py-4">
  <p class="mx-0"><b>STEP {number}:</b> {@render text()}</p>
  {@render children?.()}
</section>
