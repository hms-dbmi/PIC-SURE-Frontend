<script lang="ts">
  import { resolve } from '$app/paths';
  import { goto } from '$app/navigation';
  import type { Attachment } from 'svelte/attachments';

  import { config } from '#lib/config/config.svelte.ts';
  import { datasets } from '#lib/datasets/datasets.svelte.ts';
  import type { DataSet } from '#lib/api/picsure/datasets.ts';

  import ErrorAlert from '#lib/ui/ErrorAlert.svelte';
  import Content from '#lib/shell/Content.svelte';
  import ClientTable from '#lib/ui/datatable/ClientTable.svelte';
  import type { Column } from '#lib/ui/datatable/types.ts';
  import DatasetCell from '#lib/datasets/components/cells/DatasetCell.svelte';
  import FormatsCell from '#lib/datasets/components/cells/FormatsCell.svelte';
  import Actions from '#lib/datasets/components/cells/Actions.svelte';
  import Loading from '#lib/ui/Loading.svelte';
  import Button from '#lib/ui/Button.svelte';

  const columns: Column<DataSet>[] = [
    { dataElement: 'rawStartTime', label: 'Dataset', sort: true, cell: dataset },
    { dataElement: 'variants', label: 'Formats', cell: formats },
    { dataElement: 'uuid', label: 'Actions', class: 'text-right', cell: actions },
  ];

  const rowClickHandler = ({ uuid }: DataSet) => {
    goto(resolve('/(picsure)/(authorized)/dataset/[uuid]', { uuid }));
  };

  // Deleting the last active row removes the focused Delete button with the table, so focus moves
  // to the heading that replaces it.
  let hadActive = false;
  $effect(() => {
    if (datasets.active.length > 0) hadActive = true;
  });
  const focusAfterLastDelete: Attachment<HTMLElement> = (heading) => {
    if (hadActive) heading.focus();
  };
</script>

{#snippet dataset(row: DataSet)}
  <DatasetCell dataset={row} />
{/snippet}

{#snippet formats(row: DataSet)}
  <FormatsCell variants={row.variants} />
{/snippet}

{#snippet actions(row: DataSet)}
  <Actions uuid={row.uuid} archived={row.archived} />
{/snippet}

<svelte:head>
  <title>{config.branding.applicationName} | Datasets</title>
</svelte:head>

<Content title="Manage Datasets">
  {#await datasets.load()}
    <Loading />
  {:then}
    {#if datasets.active.length === 0}
      <h2 class="my-2" tabindex="-1" {@attach focusAfterLastDelete}>Active Datasets</h2>
      {#if datasets.archived.length > 0}
        <p data-testid="dataset-no-active" class="py-6 text-center">No active datasets.</p>
      {:else}
        <section data-testid="dataset-first-visit" class="py-12 text-center">
          <p class="mb-2 text-lg">You have not saved a dataset yet.</p>
          <p class="mb-4">
            Build a cohort in Explore, then choose Prepare for Analysis. You name the dataset as
            part of the export.
          </p>
          <Button href={resolve('/(picsure)/(public)/explorer')}>Go to Explore</Button>
        </section>
      {/if}
    {:else}
      <ClientTable
        isClickable
        searchable
        tableName="ActiveDatasets"
        data-testid="dataset-active-table"
        id="dataset-active-table"
        title="Active Datasets"
        rows={datasets.active}
        {rowClickHandler}
        rowClickKeys={['v']}
        {columns}
      />
    {/if}
    {#if datasets.active.length > 0 || datasets.archived.length > 0}
      {#if datasets.showArchived}
        <ClientTable
          isClickable
          searchable
          tableName="ArchivedDatasets"
          data-testid="dataset-archived-table"
          id="dataset-archived-table"
          title="Deleted Datasets"
          rows={datasets.archived}
          {rowClickHandler}
          rowClickKeys={['v']}
          {columns}
        />
      {/if}
      <Button
        data-testid="dataset-toggle-archive"
        variant="filled-secondary"
        onclick={datasets.toggleShowArchived}
        >{datasets.showArchived ? 'Hide' : 'Show'} deleted datasets</Button
      >
    {/if}
  {:catch}
    <ErrorAlert title="API Error">Something went wrong when sending your request.</ErrorAlert>
  {/await}
</Content>
