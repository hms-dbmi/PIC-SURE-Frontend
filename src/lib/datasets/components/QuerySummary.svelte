<script lang="ts">
  import { onDestroy } from 'svelte';
  import { resolve } from '$app/paths';
  import { goto } from '$app/navigation';
  import { toaster } from '#lib/ui/toaster.ts';
  import { config } from '#lib/config/config.svelte.ts';

  import {
    loadQuerySummaryData,
    estimateQuery,
    type QuerySummaryData,
    type QueryEstimate,
  } from '#lib/query/restore.ts';

  import type { Query } from '#lib/query/query.ts';
  import { QueryVersion } from '#lib/api/picsure/datasets.ts';
  import {
    ENSURE_MAX_DEPTH,
    exportState,
    getConceptDetails,
    mapSearchResultAsExport,
  } from '#lib/explorer/index.ts';
  import { getConceptTree } from '#lib/api/picsure/dictionary.ts';

  import { filterState, unconsentedFilters } from '#lib/query/filters.svelte.ts';
  import { studyLabel, type Filter } from '#lib/query/filter.svelte.ts';
  import { session } from '#lib/auth/session.svelte.ts';

  import CohortTree from '#lib/datasets/components/CohortTree.svelte';
  import ErrorAlert from '#lib/ui/ErrorAlert.svelte';
  import ConfirmButton from '#lib/ui/ConfirmButton.svelte';
  import ConfirmDialog from '#lib/ui/dialog/ConfirmDialog.svelte';
  import Popover from '#lib/ui/popover/Popover.svelte';
  import SkeletonBar from '#lib/ui/skeleton/SkeletonBar.svelte';
  import Button from '#lib/ui/Button.svelte';
  import { buttonSizes } from '#lib/ui/button.ts';

  interface Props {
    query: Query;
    sourceVersion: QueryVersion;
    name?: string;
  }

  let { query, sourceVersion, name }: Props = $props();

  let modal = $state(false);
  let hasExistingFilters = $derived(filterState.all.length > 0);
  let estimate: QueryEstimate = $derived(estimateQuery(query));
  let queryData: QuerySummaryData = $derived(
    loadQuerySummaryData(query, {
      getConceptDetails,
      getConceptTree: (dataset, conceptPath) =>
        getConceptTree(dataset, ENSURE_MAX_DEPTH, conceptPath),
      bypassConceptLookup: config.settings.dataset.bypassConceptLookup,
    }),
  );

  let unconsented: Filter[] = $state.raw([]);
  let unconsentedModal = $state(false);
  let restoring = $state(false);
  let mounted = true;
  onDestroy(() => (mounted = false));

  /**
   * Checks the saved filters against the user's consents before replacing anything, so a restore
   * the user backs out of, or whose access can't be loaded, leaves the active query as it was.
   * Consents can take seconds to arrive, so a restore whose page the user has left by then is
   * dropped.
   */
  async function setFilters({ withoutUnconsented = false } = {}) {
    modal = false;
    restoring = true;
    const [exportdata, savedTree, genomicData, consents] = await Promise.all([
      queryData.exports,
      queryData.filterTree,
      queryData.genomicFilters,
      session.ensureConsentsLoaded(),
    ]).finally(() => (restoring = false));
    if (!consents || !mounted) return;

    let tree = savedTree;
    const denied = unconsentedFilters(savedTree, consents);
    if (denied.length > 0) {
      if (!withoutUnconsented) {
        unconsented = denied;
        unconsentedModal = true;
        return;
      }
      tree = savedTree.clone();
      tree.remove(...unconsentedFilters(tree, consents));
    }

    exportState.replace(exportdata.map(mapSearchResultAsExport));
    filterState.restore(tree, genomicData);
    // Success toasts hide after two seconds; raised before the navigation, it can expire while
    // the explorer renders.
    await goto(resolve('explorer'));
    toaster.success({
      description: `Filters restored for ${name ? name + ' dataset' : 'dataset'}.`,
    });
  }

  let restoreQueryButton = $derived(
    sourceVersion === QueryVersion.V3 ||
      (sourceVersion === QueryVersion.V2 && config.features.restoreV2queries),
  );
</script>

{#await queryData.errors}
  <div class="float-right placeholder animate-pulse {buttonSizes.compact}">Restore Filters</div>
{:then errors}
  {@const hasErrors = errors.length > 0}
  {#if hasErrors}
    {@const plural = errors.length > 1 ? 's' : ''}
    <ErrorAlert title="API Error" color="warning">
      An error occurred while retrieving additional filter information for path{plural}:
      {#if errors.length > 1}
        <ul>
          {#each errors as path}
            <li>{path}</li>
          {/each}
        </ul>
      {:else}
        {errors[0]}
      {/if}
    </ErrorAlert>
  {/if}
  {#if restoreQueryButton && !hasErrors}
    <div class="float-right">
      <ConfirmButton
        label={restoring ? 'Restoring…' : 'Restore Filters'}
        disabled={restoring}
        variant="filled-surface"
        size="sm"
        class="float-right"
        bind:open={modal}
        title="Restore Filters"
        data-testid="dataset-restore-filters"
        confirmLabel="Restore Filters"
        onconfirm={() => setFilters()}
      >
        {#if hasExistingFilters}
          <ErrorAlert icon color="warning">You already have active filters.</ErrorAlert>
        {/if}
        <p>Do you want to set these as your active filters and redirect to Explore?</p>
      </ConfirmButton>
      <ConfirmDialog
        bind:open={unconsentedModal}
        title="Restore Filters"
        data-testid="dataset-restore-unconsented"
        confirmLabel="Restore Without Them"
        onconfirm={() => setFilters({ withoutUnconsented: true })}
      >
        <ErrorAlert icon color="warning">
          You are not authorized to access the data for these filters:
        </ErrorAlert>
        <ul class="list-disc pl-6 my-2">
          {#each unconsented as filter (filter.uuid)}
            {@const study = studyLabel(filter.searchResult, { compact: true }) || filter.dataset}
            <li>{filter.variableName || filter.id}{study ? ` (${study})` : ''}</li>
          {/each}
        </ul>
        <p>Do you want to restore the rest of this dataset without them and redirect to Explore?</p>
      </ConfirmDialog>
    </div>
  {:else}
    <div class="float-right">
      <Popover data-testid="dataset-restore-popover" triggerTypes={['hover', 'focus']}>
        {#snippet trigger(props)}
          <Button {...props} variant="filled-surface" size="sm" aria-disabled="true"
            >Restore Filters</Button
          >
        {/snippet}
        {#if hasErrors}
          This query can't currently be restored because it has returned errors. Refresh or contact
          an admin.
        {:else}
          Restoring queries made before the OR feature was introduced is not supported.
        {/if}
      </Popover>
    </div>
  {/if}
{/await}

<section data-testid="dataset-tree-container" class={`my-4 query-version-${sourceVersion}`}>
  <h2 class="text-left h4 mb-2 mt-6">Cohort and Variables</h2>
  <p class="text-sm text-surface-700 mx-0 mt-0 mb-3">
    Variables in blue are filters. Their condition is shown beside the name.
  </p>
  {#await Promise.all([queryData.filterTree, queryData.genomicFilters, queryData.exports])}
    <div class="grid grid-cols-10 gap-4">
      {#each { length: estimate.filters + estimate.exports }}
        <SkeletonBar />
      {/each}
    </div>
  {:then [filterTree, genomicFilters, exports]}
    <CohortTree {filterTree} {genomicFilters} {exports} />
  {:catch}
    <ErrorAlert title="API Error" color="warning">
      The filters of this dataset could not be loaded.
    </ErrorAlert>
    {#await Promise.all( [queryData.genomicFilters, queryData.exports], ) then [genomicFilters, exports]}
      <CohortTree filterTree={undefined} {genomicFilters} {exports} />
    {/await}
  {/await}
</section>
