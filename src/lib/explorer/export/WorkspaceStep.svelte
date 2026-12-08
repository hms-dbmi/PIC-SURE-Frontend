<script lang="ts">
  import { config } from '#lib/config/config.svelte.ts';
  import { sanitizeHTML } from '#lib/utils/html.ts';
  import AnalysisStep from './AnalysisStep.svelte';
  import AnalysisPlatformLinks from './AnalysisPlatformLinks.svelte';

  const { number }: { number: number } = $props();

  const FALLBACK_TEXT = 'Create a workspace in one of these analysis platforms.';
  const workspaceText = $derived(config.branding.explorePage.analysisSteps.workspace.trim());
</script>

<AnalysisStep {number}>
  {#snippet text()}
    {#if workspaceText}
      <!-- eslint-disable-next-line svelte/no-at-html-tags -->
      <span>{@html sanitizeHTML(workspaceText)}</span>
    {:else}
      {FALLBACK_TEXT}
    {/if}
  {/snippet}
  <AnalysisPlatformLinks />
</AnalysisStep>
