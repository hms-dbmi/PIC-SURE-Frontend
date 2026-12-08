<script lang="ts">
  import { untrack } from 'svelte';
  import Button from '#lib/ui/Button.svelte';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import ExportStepper from '#lib/explorer/export/ExportStepper.svelte';
  import { filterState } from '#lib/query/filters.svelte.ts';
  import { exportState } from '#lib/explorer/export/export.svelte.ts';
  import type { ExportRowInterface } from '#lib/explorer/export/ExportRow.ts';
  import Content from '#lib/shell/Content.svelte';
  import { config } from '#lib/config/config.svelte.ts';
  import { session } from '#lib/auth/session.svelte.ts';
  import { loginRedirectPath } from '#lib/auth/loginRedirect.ts';
  import { appPath } from '#lib/utils/appPath.ts';
  import { goto } from '$app/navigation';
  import { userMessage } from '#lib/api/errors.ts';
  import { getDataset } from '#lib/api/picsure/datasets.ts';
  import { canExportAgain, loadSavedExport } from '#lib/explorer/export/savedDataset.ts';
  import ErrorAlert from '#lib/ui/ErrorAlert.svelte';
  import Loading from '#lib/ui/Loading.svelte';

  const datasetUuid = page.url.searchParams.get('dataset');
  let savedExport: ReturnType<typeof loadSaved> | undefined = $state();
  let endedSessions = $state(0);

  class NotExportable extends Error {}

  async function loadSaved(uuid: string) {
    const ended = session.endSignal;
    const dataset = await getDataset(encodeURIComponent(uuid), ended);
    ended.throwIfAborted();
    if (dataset.archived) {
      throw new NotExportable(
        'This dataset is deleted. Restore it from Manage Datasets to export it again.',
      );
    }
    if (!canExportAgain(dataset)) throw new NotExportable('This dataset cannot be exported again.');
    return loadSavedExport(dataset);
  }

  // Follows the session, which can change in another tab: each sign-in loads the dataset for that
  // user, and a sign-out or another user's token drops what the last one loaded and restarts an
  // Explore export.
  $effect(() =>
    session.onEnd(() => {
      savedExport = undefined;
      endedSessions++;
    }),
  );
  $effect(() => {
    if (!datasetUuid) return;
    if (!session.isLoggedIn) savedExport = undefined;
    else if (!savedExport) savedExport = untrack(() => loadSaved(datasetUuid));
  });

  const exportRows: ExportRowInterface[] = $derived(
    exportState.variables.map((exp) => ({
      ref: exp,
      selected: true,
      variableId: exp.conceptPath,
      name: exp.display || exp.searchResult?.display || exp.searchResult?.name,
      description: exp.searchResult?.description,
      type: exp.searchResult?.type,
    })),
  );
  const filterRows: ExportRowInterface[] = $derived(
    filterState.all.map((filter) => ({
      ref: filter,
      selected: true,
      variableId: filter.id,
      name: filter.searchResult?.display || filter.variableName,
      description: filter.searchResult?.description,
      type: filter.searchResult?.type,
    })),
  );
  const systemFieldRows: ExportRowInterface[] = $derived(
    config.settings.exportSystemFields.map((conceptPath: string) => ({
      selected: true,
      variableId: conceptPath,
      name: conceptPath.replace(/^\\/, '').replace(/\\$/, ''),
    })),
  );
  const patientIdRow: ExportRowInterface = {
    selected: true,
    variableId: '\\_Patient ID\\',
    name: 'Patient ID',
    description: 'Patient identifier.',
    type: 'Categorical',
  };
</script>

<Content
  backUrl={datasetUuid ? `/dataset/${encodeURIComponent(datasetUuid)}` : '/explorer'}
  backTitle={datasetUuid ? 'Back to Dataset' : 'Back to Explore'}
  title="Export Data for Research Analysis"
>
  {#if !session.isLoggedIn}
    <div class="flex flex-col items-center justify-center m-8">
      <p>You are not logged in. To export the data for your selected cohort, please log in.</p>
      <div class="flex gap-4">
        <Button
          class="m-4"
          onclick={() => {
            goto(resolve(appPath(loginRedirectPath(page.url))));
          }}>Go to Login</Button
        >
      </div>
    </div>
  {:else if datasetUuid}
    {#await savedExport}
      <Loading />
    {:then loaded}
      {#if loaded}
        <section class="flex justify-center items-center w-full h-full mt-8">
          <ExportStepper
            saved={loaded.saved}
            rows={[patientIdRow, ...systemFieldRows, ...loaded.rows]}
          />
        </section>
      {:else}
        <Loading />
      {/if}
    {:catch error}
      {#if error instanceof NotExportable}
        <ErrorAlert color="warning" title="Export unavailable">{error.message}</ErrorAlert>
      {:else}
        <ErrorAlert title="API Error">
          {userMessage(error, `An error occurred while retrieving dataset ${datasetUuid}.`)}
        </ErrorAlert>
      {/if}
    {/await}
  {:else if exportState.variables.length > 0 || filterState.all.length > 0}
    {#key endedSessions}
      <section class="flex justify-center items-center w-full h-full mt-8">
        <ExportStepper rows={[patientIdRow, ...systemFieldRows, ...filterRows, ...exportRows]} />
      </section>
    {/key}
  {:else}
    <div class="flex flex-col items-center justify-center m-8">
      <p>No filters or exports have been created.</p>
      <div class="flex gap-4">
        <Button
          class="m-4"
          onclick={() => {
            goto(resolve('explorer?startTour=true'));
          }}>Learn How</Button
        >
      </div>
    </div>
  {/if}
</Content>
