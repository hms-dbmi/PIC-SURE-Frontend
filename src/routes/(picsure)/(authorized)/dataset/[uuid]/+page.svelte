<script lang="ts">
  import { page } from '$app/state';
  import { resolve } from '$app/paths';

  import { userMessage } from '#lib/api/errors.ts';
  import { config } from '#lib/config/config.svelte.ts';

  import { QueryVersion, type DataSet } from '#lib/api/picsure/datasets.ts';
  import { datasets } from '#lib/datasets/datasets.svelte.ts';
  import { canExportAgain, conceptLookup } from '#lib/explorer/index.ts';
  import { loadQuerySummaryData } from '#lib/query/restore.ts';
  import { appPath } from '#lib/utils/appPath.ts';

  import Content from '#lib/shell/Content.svelte';
  import ErrorAlert from '#lib/ui/ErrorAlert.svelte';
  import QuerySummary from '#lib/datasets/components/QuerySummary.svelte';
  import RestoreFilters from '#lib/datasets/components/RestoreFilters.svelte';
  import Loading from '#lib/ui/Loading.svelte';
  import CopyButton from '#lib/ui/CopyButton.svelte';
  import Button from '#lib/ui/Button.svelte';

  let dataset: DataSet | undefined = $state.raw({
    sourceVersion: QueryVersion.UNKNOWN,
    uuid: '',
    user: '',
    name: '',
    archived: false,
    metadata: {},
    query: null,
    queryId: '',
    startTime: '',
    rawStartTime: 0,
    status: 'UNDEFINED',
    variants: [],
  });

  const queryData = $derived(
    dataset?.query ? loadQuerySummaryData(dataset.query, conceptLookup) : undefined,
  );

  async function loadDataset() {
    if (page.params?.uuid) {
      dataset = await datasets.get(page.params.uuid);
    }
  }
</script>

<svelte:head>
  <title>{config.branding.applicationName} | Dataset</title>
</svelte:head>

<Content title="View Dataset" backUrl="/dataset" backTitle="Back to Datasets">
  {#await loadDataset()}
    <Loading />
  {:then}
    {#if dataset?.queryId}
      <section data-testid="dataset-summary-container" class="my-4">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2 mt-6">
          <h2 class="text-left h4 m-0">Dataset ID Summary</h2>
          <div class="flex flex-wrap gap-2">
            {#if canExportAgain(dataset)}
              <Button
                size="sm"
                href={resolve(appPath(`/explorer/export?dataset=${dataset.uuid}`))}
                data-testid="dataset-export">Export</Button
              >
            {/if}
            {#if queryData}
              <RestoreFilters
                {queryData}
                sourceVersion={dataset.sourceVersion}
                name={dataset.name}
              />
            {/if}
          </div>
        </div>
        <table class="table">
          <tbody>
            <tr>
              <td>Dataset ID Name:</td>
              <td class="text-surface-700" data-testid="dataset-summary-name">{dataset.name}</td>
            </tr>
            <tr>
              <td>Dataset ID:</td>
              <td class="text-surface-700" data-testid="dataset-summary-uuid">
                <span class="monospace break-all">{dataset.queryId}</span>
                <CopyButton
                  data-testid="dataset-query-copy-{dataset.queryId}"
                  useIcon
                  itemToCopy={dataset.queryId}
                />
              </td>
            </tr>
          </tbody>
        </table>
      </section>
    {/if}
    {#if dataset?.query && dataset?.queryId && queryData}
      <QuerySummary query={dataset.query} {queryData} sourceVersion={dataset.sourceVersion} />
    {:else}
      <ErrorAlert color="warning">Invalid query object.</ErrorAlert>
    {/if}
  {:catch error}
    <ErrorAlert title="API Error">
      {userMessage(error, `An error occurred while retrieving dataset ${page.params.uuid}.`)}
    </ErrorAlert>
  {/await}
</Content>
