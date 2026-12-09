<script lang="ts">
  import { onDestroy } from 'svelte';
  import { config } from '#lib/config/config.svelte.ts';
  import { ExportStatusError, getSignedUrl } from '#lib/api/picsure/query.ts';
  import { userMessage } from '#lib/api/errors.ts';
  import Loading from '#lib/ui/Loading.svelte';
  import { toaster } from '#lib/ui/toaster.ts';
  import { exportState } from '#lib/explorer/export/export.svelte.ts';
  import { log, createLog } from '#lib/telemetry/logger.ts';
  import Button from '#lib/ui/Button.svelte';
  import { openExternal } from '#lib/shell/ExternalLinkWarning.svelte';
  import { pfbSteps } from './analysisSteps.ts';
  import AnalysisStep from './AnalysisStep.svelte';
  import WorkspaceStep from './WorkspaceStep.svelte';

  const SEND_TEXT =
    'Send your PFB file to your workspace. The platform opens in a new tab and imports the file.';
  const DOWNLOAD_TEXT =
    'Download your PFB file with the button below, then upload it to your workspace.';

  const steps = $derived(pfbSteps());
  const exportLinks = $derived(config.branding.explorePage.pfbExportUrls ?? []);
  let exportingIndex: number | null = $state(null);
  // The page remounts the stepper when the session ends, so a signed URL that arrives after this
  // unmounts belongs to a page or user that is gone.
  let mounted = true;
  onDestroy(() => (mounted = false));

  async function exportSignedToUrl(index: number, url?: string) {
    if (!url) {
      console.warn('No URL provided for export');
      return;
    }

    exportingIndex = index;

    try {
      const signedUrl = await getSignedUrl(exportState.datasetId ?? '');
      if (!mounted) return;
      if (signedUrl) {
        openExternal(url + encodeURIComponent(signedUrl), url);
      } else {
        toaster.error({ title: 'Failed to get signed URL for export.', closable: true });
      }
    } catch (error) {
      if (!mounted) return;
      console.error('Error during export:', error);
      toaster.error({
        title:
          error instanceof ExportStatusError
            ? error.message
            : userMessage(error, 'Export failed. Please try again.'),
        closable: true,
      });
    } finally {
      exportingIndex = null;
    }
  }
</script>

<div class="divide-y divide-surface-300-700">
  {#each steps as step, index (step)}
    {#if step === 'workspace'}
      <WorkspaceStep number={index + 1} />
    {:else if step === 'send'}
      <AnalysisStep number={index + 1}>
        {#snippet text()}{SEND_TEXT}{/snippet}
        <div class="flex flex-wrap justify-center gap-2">
          {#each exportLinks as exportLink, linkIndex}
            {@const exporting = exportingIndex === linkIndex}
            <Button
              disabled={exportingIndex !== null}
              aria-busy={exporting || undefined}
              aria-label={exporting ? `Exporting to ${exportLink.title}` : undefined}
              variant={exporting ? 'filled-bordered-busy' : 'filled-bordered'}
              class="flex-initial w-64"
              onclick={() => {
                log(
                  createLog('EXPORT', 'export.pfb_signed_url', {
                    platform: exportLink.title,
                    datasetId: exportState.datasetId,
                  }),
                );
                exportSignedToUrl(linkIndex, exportLink.url);
              }}
            >
              {#if exporting}
                <Loading ring size="micro" color="white" label="Exporting…" />
              {:else}
                <i class="fa-solid fa-arrow-up-right-from-square"></i>
                <span>Export to {exportLink.title}</span>
              {/if}
            </Button>
          {/each}
        </div>
      </AnalysisStep>
    {:else}
      <AnalysisStep number={index + 1}>
        {#snippet text()}{DOWNLOAD_TEXT}{/snippet}
      </AnalysisStep>
    {/if}
  {/each}
</div>
