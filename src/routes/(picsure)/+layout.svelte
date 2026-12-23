<script lang="ts">
  import { onMount, untrack, type Snippet } from 'svelte';
  import { page } from '$app/state';
  import { beforeNavigate } from '$app/navigation';

  import Toaster from '#lib/ui/Toaster.svelte';
  import { setTableEvents } from '#lib/ui/datatable/context.ts';
  import { tableEvents } from '#lib/telemetry/tableEvents.ts';

  import { filterState } from '#lib/query/filters.svelte.ts';
  import { exploreMode, routeMode, type ExploreMode } from '#lib/explorer/mode.ts';

  import Shell from '#lib/shell/Shell.svelte';
  import Navigation from '#lib/shell/Navigation.svelte';
  import SiteBannerRegion from '#lib/banners/components/SiteBannerRegion.svelte';
  import SidePanel from '#lib/explorer/components/results/SidePanel.svelte';
  import Footer from '#lib/shell/Footer.svelte';
  import FilterWarning from '#lib/explorer/components/FilterWarning.svelte';
  import {
    chat,
    AssistedSearch,
    ClearNote,
    assistedSearchEnabled,
    workbenchEnabled,
  } from '#lib/assistedSearch/index.ts';

  let { children }: { children?: Snippet } = $props();
  let filterWarningTrigger: HTMLElement | undefined = $state();
  setTableEvents(tableEvents);

  let lastExploreMode: ExploreMode | undefined;
  $effect(() => {
    lastExploreMode = exploreMode() ?? lastExploreMode;
  });

  onMount(() => {
    document.body.classList.add('started');
  });

  let showSidebar = $derived(
    exploreMode() !== undefined &&
      !page.url.pathname.includes('/export') &&
      !page.url.pathname.includes('/distributions'),
  );

  let showAssistedSearch = $derived.by(() => {
    // Only the page itself, not its sub pages (the sidebar's `showSidebar` handles those the same way).
    const mode = showSidebar ? exploreMode() : undefined;
    return chat.open && mode !== undefined && assistedSearchEnabled(mode === 'discover');
  });

  // Follows the assistant, not only its flag, so a page without it is never left blank.
  let workspace = $derived(showAssistedSearch && chat.workspace);

  // Coming back to the page shows the search first: the workspace only opens when asked to. Here
  // and not when the panel is destroyed, which a quick return during its outro skips.
  $effect(() => {
    if (!showAssistedSearch) untrack(() => chat.closeWorkspace());
  });

  // Only a page that offers the assistant ends the other page's chat; a look around elsewhere keeps it.
  $effect(() => {
    const mode = exploreMode();
    if (!mode || !assistedSearchEnabled(mode === 'discover')) return;
    untrack(() => chat.enterPage(mode === 'discover'));
  });

  beforeNavigate(({ to, cancel }) => {
    const toMode = routeMode(to?.route.id);
    const notAuthorized =
      lastExploreMode !== 'explorer' && toMode === 'explorer' && filterState.hasInvalidFilter;
    const stigmatizing =
      toMode === 'discover' &&
      (filterState.hasGenomicOrSnpFilter || filterState.hasUnallowedFilter);

    if (stigmatizing || notAuthorized) {
      if (stigmatizing) filterState.warning = 'stigmatizing';
      else if (notAuthorized) filterState.warning = 'notAuthorized';

      cancel();
      const active = document.activeElement;
      filterWarningTrigger =
        active instanceof HTMLElement && active !== document.body ? active : undefined;
    }
  });
</script>

<Toaster />
<FilterWarning returnFocus={filterWarningTrigger} />
<Shell focus={workspace}>
  {#snippet header()}
    <SiteBannerRegion />
    <Navigation />
  {/snippet}
  {#snippet sidebarRight()}
    {#if showSidebar}
      <div id="results-sidebar" class="flex overflow-auto">
        <SidePanel>
          {#snippet clearNote()}
            <ClearNote />
          {/snippet}
        </SidePanel>
      </div>
    {/if}
  {/snippet}
  {#snippet pageTop()}
    {#if showAssistedSearch}
      <AssistedSearch session={chat} workbench={workbenchEnabled()} />
    {/if}
  {/snippet}
  {@render children?.()}
  {#snippet pageFooter()}
    <Footer />
  {/snippet}
</Shell>
