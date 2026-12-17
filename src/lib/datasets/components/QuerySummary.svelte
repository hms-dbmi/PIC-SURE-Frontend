<script lang="ts">
  import { estimateQuery, type QuerySummaryData, type QueryEstimate } from '#lib/query/restore.ts';
  import type { Query } from '#lib/query/query.ts';
  import { QueryVersion } from '#lib/api/picsure/datasets.ts';

  import CohortTree from '#lib/datasets/components/CohortTree.svelte';
  import ErrorAlert from '#lib/ui/ErrorAlert.svelte';
  import SkeletonBar from '#lib/ui/skeleton/SkeletonBar.svelte';

  interface Props {
    query: Query;
    queryData: QuerySummaryData;
    sourceVersion: QueryVersion;
  }

  let { query, queryData, sourceVersion }: Props = $props();

  let estimate: QueryEstimate = $derived(estimateQuery(query));
</script>

<section data-testid="dataset-tree-container" class={`my-4 query-version-${sourceVersion}`}>
  <h2 class="text-left h4 mb-2 mt-6">Cohort and Variables</h2>
  <p class="text-sm text-surface-700 mx-0 mt-0 mb-3">
    Variables in blue are filters. Their condition is shown beside the name.
  </p>
  {#await Promise.all( [queryData.filterTree, queryData.genomicFilters, queryData.exports, queryData.errors], )}
    <div class="grid grid-cols-10 gap-4">
      {#each { length: estimate.filters + estimate.exports }}
        <SkeletonBar />
      {/each}
    </div>
  {:then [filterTree, genomicFilters, exports, errors]}
    {#if errors.length > 0}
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
