<script lang="ts">
  import { config } from '#lib/config/config.svelte.ts';
  import { sanitizeHTML } from '#lib/utils/html.ts';
  import AnalysisStep from './AnalysisStep.svelte';
  import AnalysisPlatformLinks from './AnalysisPlatformLinks.svelte';

  const { number }: { number: number } = $props();
</script>

<AnalysisStep {number}>
  {#snippet text()}
    <!-- eslint-disable-next-line svelte/no-at-html-tags -->
    <span>{@html sanitizeHTML(config.branding.explorePage.analysisSteps.workspace)}</span>
  {/snippet}
  <AnalysisPlatformLinks />
</AnalysisStep>
