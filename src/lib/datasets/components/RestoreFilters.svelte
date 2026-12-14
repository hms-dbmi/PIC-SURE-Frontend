<script lang="ts">
  import { onDestroy } from 'svelte';
  import { resolve } from '$app/paths';
  import { goto } from '$app/navigation';
  import { toaster } from '#lib/ui/toaster.ts';
  import { config } from '#lib/config/config.svelte.ts';

  import type { QuerySummaryData } from '#lib/query/restore.ts';
  import { QueryVersion } from '#lib/api/picsure/datasets.ts';
  import { exportState, mapSearchResultAsExport } from '#lib/explorer/index.ts';
  import { filterState, unconsentedFilters } from '#lib/query/filters.svelte.ts';
  import { studyLabel, type Filter } from '#lib/query/filter.svelte.ts';
  import { session } from '#lib/auth/session.svelte.ts';

  import ErrorAlert from '#lib/ui/ErrorAlert.svelte';
  import ConfirmButton from '#lib/ui/ConfirmButton.svelte';
  import ConfirmDialog from '#lib/ui/dialog/ConfirmDialog.svelte';
  import Popover from '#lib/ui/popover/Popover.svelte';
  import Button from '#lib/ui/Button.svelte';

  interface Props {
    queryData: QuerySummaryData;
    sourceVersion: QueryVersion;
    name?: string;
  }

  let { queryData, sourceVersion, name }: Props = $props();

  let modal = $state(false);
  let hasExistingFilters = $derived(filterState.all.length > 0);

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

  let restorable = $derived(
    sourceVersion === QueryVersion.V3 ||
      (sourceVersion === QueryVersion.V2 && config.features.restoreV2queries),
  );
</script>

{#snippet unavailable(reason: string)}
  <Popover data-testid="dataset-restore-popover" triggerTypes={['hover', 'focus']}>
    {#snippet trigger(props)}
      <Button {...props} variant="filled-surface" size="sm" aria-disabled="true"
        >Restore Filters</Button
      >
    {/snippet}
    {reason}
  </Popover>
{/snippet}

{#await queryData.errors}
  <Button variant="filled-surface" size="sm" disabled>Restore Filters</Button>
{:then errors}
  {#if restorable && errors.length === 0}
    <ConfirmButton
      label={restoring ? 'Restoring…' : 'Restore Filters'}
      disabled={restoring}
      variant="filled-surface"
      size="sm"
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
  {:else if errors.length > 0}
    {@render unavailable(
      "This query can't currently be restored because it has returned errors. Refresh or contact an admin.",
    )}
  {:else}
    {@render unavailable(
      'Restoring queries made before the OR feature was introduced is not supported.',
    )}
  {/if}
{:catch}
  {@render unavailable(
    "This query can't currently be restored because it has returned errors. Refresh or contact an admin.",
  )}
{/await}
