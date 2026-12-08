<script lang="ts">
  import { onMount } from 'svelte';

  import { session } from '#lib/auth/session.svelte.ts';
  import { config } from '#lib/config/config.svelte.ts';
  import { exportState, mapSearchResultAsExport } from '#lib/explorer/export/export.svelte.ts';
  import type { ExportInterface } from '#lib/explorer/export/types.ts';
  import type { ExportRowInterface } from '#lib/explorer/export/ExportRow.ts';
  import { searchDictionary } from '#lib/explorer/Dictionary.ts';
  import { parseQuery } from '#lib/query/query.ts';
  import { buildRequest } from '#lib/query/build.ts';
  import { runCrossCount } from '#lib/api/picsure/query.ts';
  import { toaster } from '#lib/ui/toaster.ts';

  import Summary from './Summary.svelte';
  import DataLimitWarning from './DataLimitWarning.svelte';
  import Loading from '#lib/ui/Loading.svelte';
  import ClientTable from '#lib/ui/datatable/ClientTable.svelte';
  import type { Column } from '#lib/ui/datatable/types.ts';
  import { log, createLog } from '#lib/telemetry/logger.ts';
  import type { QueryRequest } from '#lib/api/picsure/query.types.ts';

  interface Props {
    query: QueryRequest;
    rows: ExportRowInterface[];
    /** True while sample identifiers the user asked for are looked up. */
    loadingSampleIds?: boolean;
  }

  let { query, rows, loadingSampleIds = $bindable(false) }: Props = $props();

  const columns: Column<ExportRowInterface>[] = [
    { dataElement: 'name', label: 'Variable Name', sort: true },
    { dataElement: 'description', label: 'Variable Description', sort: true },
    { dataElement: 'type', label: 'Type', sort: true, class: 'text-center' },
  ];

  let sampleIds = $state(false);
  // The sample identifiers the box added, so unticking it removes them.
  let lastExports: ExportInterface[] = $state.raw([]);
  let checkingSampleIds = $state(false);
  // A lookup that finishes after the step closed or a logout discarded the query changes nothing.
  let gone = false;

  onMount(() => {
    const stopListening = session.onQueryDiscard(() => {
      gone = true;
    });
    return () => {
      gone = true;
      stopListening();
    };
  });

  onMount(async () => {
    if (exportState.savedDataset) return;
    const exportedSampleIds = exportState.variables.filter((e: ExportInterface) =>
      e.conceptPath.includes('SAMPLE_ID'),
    );
    if (exportedSampleIds.length === 0) return;
    checkingSampleIds = true;
    try {
      const genomicConcepts = await getGenomicConcepts();
      const matchingSampleIds = exportedSampleIds.filter((sampleId) =>
        genomicConcepts.some((concept) => concept.conceptPath === sampleId.conceptPath),
      );
      sampleIds = genomicConcepts.length > 0 && matchingSampleIds.length === genomicConcepts.length;
      if (sampleIds) {
        lastExports = matchingSampleIds;
      }
    } catch (error) {
      // The box stays unticked; ticking it runs the lookup again and reports a failure.
      console.error('Error checking the exported sample IDs', error);
    } finally {
      checkingSampleIds = false;
    }
  });

  async function getGenomicConcepts() {
    const concepts = await searchDictionary(
      '',
      [
        {
          name: 'data_source_genomic',
          category: 'data_source',
          display: 'Genomic',
          description: 'Associated with genomic data',
          count: 0,
        },
      ],
      { pageNumber: 0, pageSize: 10000 },
    );

    if (concepts.content.length === 0) {
      return [];
    }

    // Get sample ID counts via cross counts query
    const crossCountFields = concepts.content.map((concept) => concept.conceptPath);
    const { phenotypicClause, genomicFilters } = parseQuery($state.snapshot(query).query);
    const crossCountRequest = buildRequest(
      { phenotypicClause, genomicFilters },
      'CROSS_COUNT',
      (crossCountQuery) => ({ ...crossCountQuery, select: crossCountFields }),
    );

    const crossCountResponse = await runCrossCount(crossCountRequest);

    // Filter and return only concepts with counts > 0
    return concepts.content.filter((concept) => crossCountResponse[concept.conceptPath] > 0);
  }

  async function toggleSampleIds() {
    log(createLog('EXPORT', 'export.toggle_sample_id', { included: sampleIds }));
    try {
      loadingSampleIds = true;
      if (!sampleIds) {
        exportState.removeAll(lastExports);
        return;
      }

      const genomicConcepts = await getGenomicConcepts();
      if (gone) return;

      const newExports = genomicConcepts.map(mapSearchResultAsExport);
      exportState.addAll(newExports);
      lastExports = newExports;
    } catch (error) {
      if (gone) return;
      console.error('Error in toggleSampleIds', error);
      toaster.error({
        description:
          'We were unable to fetch the sample IDs for your selected data. Please try again later.',
      });
      sampleIds = false;
    } finally {
      loadingSampleIds = false;
    }
  }
</script>

<div id="export-review-step" class="flex flex-col w-full h-full">
  {#if !exportState.savedDataset}
    <p id="export-review-intro" class="mb-3">
      If you would like to add additional variables, click the Back to Explore button.
      {#if config.features.explorer.enableSampleIdCheckbox}
        If you would like to include the sample identifiers of your cohort, click the checkbox
        below.
      {/if}
    </p>
  {/if}
  {#if config.features.explorer.enableSampleIdCheckbox && !exportState.savedDataset}
    <div class="flex items-center gap-2 mb-5">
      <label
        for="export-sample-ids"
        class="flex items-center gap-2"
        data-testid="export-sample-ids-label"
      >
        {#if checkingSampleIds}
          <Loading size="micro" ring />
        {:else}
          <input
            type="checkbox"
            data-testid="export-sample-ids-checkbox"
            id="export-sample-ids"
            bind:checked={sampleIds}
            disabled={loadingSampleIds}
            onchange={toggleSampleIds}
          />
        {/if}
        <span>Include sample identifiers</span>
      </label>
      {#if loadingSampleIds}
        <Loading ring size="micro" label="Loading sample IDs" />
      {/if}
    </div>
  {/if}
  <Summary />
  <section class="w-full">
    <DataLimitWarning data-testid="export-review-error" />
    <ClientTable
      tableName="ExportSummary"
      data-testid="export-summary-table"
      id="export-summary-table"
      ariaLabel="Export summary"
      {rows}
      {columns}
    />
  </section>
</div>
