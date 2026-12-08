<script lang="ts">
  import Button from '#lib/ui/Button.svelte';
  import { ApiError, userMessage } from '#lib/api/errors.ts';
  import { config } from '#lib/config/config.svelte.ts';
  import type { QueryRequest } from '#lib/api/picsure/query.types.ts';
  import { ExportStatusError, getQueryResult } from '#lib/api/picsure/query.ts';
  import ConfirmDialog from '#lib/ui/dialog/ConfirmDialog.svelte';
  import ErrorAlert from '#lib/ui/ErrorAlert.svelte';
  import { toaster } from '#lib/ui/toaster.ts';
  import Loading from '#lib/ui/Loading.svelte';
  import { log, createLog } from '#lib/telemetry/logger.ts';
  interface Props {
    query: QueryRequest;
    datasetId: string | undefined;
  }

  let { query, datasetId }: Props = $props();
  let modalOpen: boolean = $state(false);
  let isDownloading: boolean = $state(false);

  const resultType = $derived(query.query.expectedResultType);
  const format = $derived(
    resultType === 'DATAFRAME' || resultType === 'DATAFRAME_TIMESERIES'
      ? { label: 'Download as CSV', file: 'pic-sure-data.csv' }
      : resultType === 'DATAFRAME_PFB' && config.features.explorer.enablePfbExport
        ? { label: 'Download as PFB', file: 'pic-sure-data.avro' }
        : { label: 'Download is Disabled', file: undefined },
  );

  async function download(): Promise<void> {
    if (isDownloading || !config.features.explorer.allowDownload) {
      return;
    }
    if (!datasetId) {
      console.error('No dataset ID provided');
      toaster.error({
        title: 'No dataset ID provided. Go back and save a dataset and try again.',
        closable: true,
      });
      return;
    }
    try {
      isDownloading = true;
      log(
        createLog('DOWNLOAD', 'export.download_clicked', {
          type: resultType,
          datasetId,
        }),
      );
      const startTime = performance.now();
      const res = await getQueryResult(datasetId);
      const duration = Math.round(performance.now() - startTime);
      const blob = new Blob([res], { type: 'octet/stream' });

      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      if (format.file) link.download = format.file;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      log(
        createLog(
          'DOWNLOAD',
          'export.download_success',
          { type: resultType, datasetId },
          { status: 200, bytes: blob.size, duration },
        ),
      );
    } catch (error) {
      console.error('Error in onCompleteHandler', error);
      const message = error instanceof ExportStatusError ? error.message : userMessage(error, '');
      if (message) {
        toaster.error({ title: message, closable: true });
      }
      log(
        createLog(
          'DOWNLOAD',
          'export.download_error',
          { type: resultType, datasetId },
          {
            status: error instanceof ApiError ? error.status : undefined,
            error: { message: (error as Error).message },
          },
        ),
      );
    } finally {
      isDownloading = false;
    }
  }
</script>

<div class="flex items-center m-1">
  {#if config.features.explorer.allowDownload}
    <ConfirmDialog
      bind:open={modalOpen}
      title={config.branding.explorePage.confirmDownloadTitle ||
        'Are you sure you want to download data?'}
      size="half"
      confirmLabel="Download"
      onconfirm={() => download()}
    >
      {config.branding.explorePage.confirmDownloadMessage ||
        'This action will download the data to your local machine. Are you sure you want to proceed?'}
    </ConfirmDialog>
    <Button
      disabled={isDownloading}
      onclick={() => (config.features.confirmDownload ? (modalOpen = true) : download())}
      ><i class="fa-solid fa-download mr-1"></i>{format.label}
      {#if isDownloading}
        <Loading ring size="micro" color="white" />
      {/if}
    </Button>
  {:else}
    <ErrorAlert title="Download is disabled!" color="warning" solid={true}>
      <p>Downloading data is disabled. Please contact the administrator to enable this feature.</p>
    </ErrorAlert>
  {/if}
</div>
