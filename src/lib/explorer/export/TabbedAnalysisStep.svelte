<script lang="ts">
  import { config } from '#lib/config/config.svelte.ts';
  import Tabs, { type Tab } from '#lib/ui/Tabs.svelte';
  import CodeBlock from '#lib/ui/CodeBlock.svelte';
  import UserToken from '#lib/auth/components/UserToken.svelte';
  import { exportState } from '#lib/explorer/export/export.svelte.ts';
  import { log, createLog } from '#lib/telemetry/logger.ts';
  import { dataFrameSteps } from './analysisSteps.ts';
  import AnalysisStep from './AnalysisStep.svelte';
  import WorkspaceStep from './WorkspaceStep.svelte';

  type Language = 'Python' | 'R';

  const tabs: Tab<Language>[] = [
    { value: 'Python', label: 'Python' },
    { value: 'R', label: 'R' },
  ];
  let language: Language = $state('Python');

  const TOKEN_TEXT =
    'Copy your personal access token and save as a text file called "token.txt" in the same working directory to execute the code above.';

  const steps = $derived(dataFrameSteps());
  const datasetId = $derived(exportState.datasetId ?? 'DATASET_ID_MISSING');
</script>

<div class="divide-y divide-surface-300-700">
  {#each steps as step, index (step)}
    {#if step === 'workspace'}
      <WorkspaceStep number={index + 1} />
    {:else if step === 'code'}
      <AnalysisStep number={index + 1}>
        {#snippet text()}Copy and paste either Python or R code in an analysis workspace.{/snippet}
        <Tabs
          label="Analysis code"
          {tabs}
          value={language}
          onchange={(tab) => {
            language = tab;
            log(createLog('EXPORT', 'export.tab_change', { tab }));
          }}
        >
          {#snippet panel(tab)}
            {#if tab === 'Python'}
              <CodeBlock
                lang="python"
                code={config.branding.explorePage.codeBlocks.PythonExport.replace(
                  '{{queryId}}',
                  datasetId,
                ) || 'Code not set for Python in configuration'}
              />
            {:else}
              <CodeBlock
                lang="r"
                code={config.branding.explorePage.codeBlocks.RExport.replace(
                  '{{queryId}}',
                  datasetId,
                ) || 'Code not set for R in configuration'}
              />
            {/if}
          {/snippet}
        </Tabs>
      </AnalysisStep>
    {:else}
      <AnalysisStep number={index + 1}>
        {#snippet text()}{TOKEN_TEXT}{/snippet}
        <div class="flex justify-center">
          <UserToken />
        </div>
      </AnalysisStep>
    {/if}
  {/each}
</div>
