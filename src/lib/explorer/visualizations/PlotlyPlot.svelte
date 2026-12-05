<script lang="ts">
  import { onMount } from 'svelte';
  import type { Root, Data, Layout } from 'plotly.js-basic-dist-min';

  import {
    type PlotMeta,
    type PlotlyApi,
    plotConfig,
  } from '#lib/explorer/visualizations/plotly.ts';

  interface Props {
    index: number;
    data: Data[];
    meta: PlotMeta;
    layout: Partial<Layout>;
    plotly: PlotlyApi;
  }

  let { index, data, meta, layout, plotly }: Props = $props();

  const screenReaderText = $derived(
    meta.isCategorical
      ? 'Column chart showing the visualization of '
      : 'Histogram showing the visualization of ',
  );

  let plotContainer: Root = $state('');

  onMount(async () => {
    plotly.newPlot(plotContainer, data, layout, plotConfig(plotly, meta));
  });
</script>

<div
  id="explorer-plot-{index}"
  aria-label={screenReaderText + meta.unformatedTitle}
  title={'Visualization of ' + meta.unformatedTitle}
  bind:this={plotContainer}
></div>
