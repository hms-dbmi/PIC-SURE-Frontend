import type * as Plotly from 'plotly.js-basic-dist-min';
import type { Config, Data, Layout } from 'plotly.js-basic-dist-min';
import { config } from '#lib/config/config.svelte.ts';
import { log, createLog } from '#lib/telemetry/logger.ts';
import { truncate } from '#lib/utils/strings.ts';
import type {
  CategoricalPlotData,
  ContinuousPlotData,
  CountValue,
  ObfuscatedCount,
} from '#lib/api/picsure/visualization.types.ts';

const MAX_TITLE_LENGTH = 60;
const IMAGE_FORMAT = 'png';

/** The parts of the Plotly module the plots use. Plotly is loaded once the page is in the browser. */
export type PlotlyApi = Pick<typeof Plotly, 'newPlot' | 'downloadImage' | 'Icons'>;

export type PlotMeta = {
  isCategorical: boolean;
  unformatedTitle: string;
  conceptPath?: string;
};

export type PlotValues = {
  data: Data[];
  layout: Partial<Layout>;
  meta: PlotMeta;
};

/**
 * The plot's Plotly config. Plotly's own image download button can't be observed, so it is
 * replaced with one that logs the download before starting it.
 */
export function plotConfig(
  plotly: Pick<PlotlyApi, 'downloadImage' | 'Icons'>,
  meta: PlotMeta,
): Partial<Config> {
  return {
    editable: true,
    displayModeBar: true,
    modeBarButtonsToRemove: [
      'toImage',
      'pan2d',
      'select2d',
      'lasso2d',
      'zoomIn2d',
      'zoomOut2d',
      'autoScale2d',
      'sendDataToCloud',
    ],
    modeBarButtonsToAdd: [
      {
        name: 'downloadImage',
        title: `Download plot as a ${IMAGE_FORMAT}`,
        icon: plotly.Icons.camera,
        click: (plot) => {
          log(
            createLog('DOWNLOAD', 'visualization.image_download', {
              title: meta.unformatedTitle,
              conceptPath: meta.conceptPath,
              format: IMAGE_FORMAT,
            }),
          );
          plotly
            .downloadImage(plot, {
              format: IMAGE_FORMAT,
              filename: meta.unformatedTitle,
              width: null,
              height: null,
            })
            .catch((error) => console.error('Plot image download failed', error));
        },
      },
    ],
  };
}

function getColors(num: number) {
  const defaultColors = config.settings.distributionExplorer.graphColors;
  const colors = [];
  for (let i = 0; i < num; i++) {
    colors.push(defaultColors[i % defaultColors.length]);
  }
  return colors;
}

function getSubTitle(inData: CategoricalPlotData | ContinuousPlotData) {
  return inData.subtitle || '';
}

function shortenTitle(title: string) {
  return truncate(title, MAX_TITLE_LENGTH);
}

export function normalizeCount(value: CountValue): ObfuscatedCount {
  return typeof value === 'number'
    ? { count: value, display: String(value), variance: null }
    : value;
}

function toBars(values: ObfuscatedCount[]) {
  const solidBar: number[] = [];
  const hatchedBar: number[] = [];
  const labels: string[] = [];

  values.forEach(({ count, display, variance }) => {
    const halfWidth = variance ?? 0;
    const solid = Math.max(0, count - halfWidth);
    solidBar.push(solid);
    hatchedBar.push(count + halfWidth - solid);
    labels.push(display);
  });
  return { solidBar, hatchedBar, labels };
}

export function createCategoryPlot(inData: CategoricalPlotData): PlotValues {
  const keys = Object.keys(inData.categoricalMap);
  const values = Object.values(inData.categoricalMap).map(normalizeCount);
  const { solidBar, hatchedBar, labels } = toBars(values);

  const colors: string[] = getColors(values.length);
  const title = shortenTitle(inData.title);
  const subtitle = getSubTitle(inData);
  const data: Data[] = [
    {
      x: keys,
      y: solidBar,
      name: title,
      type: 'bar',
      showlegend: false,
      marker: {
        color: colors,
      },
    },
    {
      // Hatched uncertainty band stacked on the solid bar
      x: keys,
      y: hatchedBar,
      name: 'Obfuscated Data',
      showlegend: false,
      type: 'bar',
      marker: {
        color: colors,
        pattern: {
          shape: '/',
          size: 20,
          solidity: 0.5,
        },
      },
      text: labels,
      textposition: 'outside',
    },
  ];

  const layout: Partial<Layout> = {
    title: {
      text: title,
      subtitle: {
        text: subtitle,
      },
    },
    width: inData.chartWidth || 500,
    height: inData.chartHeight || 600,
    hovermode: false,
    font: {
      family: 'Nunito Sans, sans-serif',
    },
    xaxis: {
      title: {
        text: inData.xaxisName,
      },
      automargin: true,
    },
    yaxis: {
      title: {
        text: inData.yaxisName,
      },
      automargin: true,
    },
    barmode: 'stack',
  };

  return {
    data,
    layout,
    meta: {
      isCategorical: true,
      unformatedTitle: inData.title,
      conceptPath: inData.conceptPath,
    },
  };
}

export function createContinuousPlot(inData: ContinuousPlotData): PlotValues {
  const orderedKeys: string[] = [];
  const orderedValues: ObfuscatedCount[] = [];
  Object.keys(inData.continuousMap)
    .sort((a, b) => {
      // sort the keys by the lower limit of the range
      let aLowerLimit = parseFloat(a.split(' -')[0]);
      let bLowerLimit = parseFloat(b.split(' -')[0]);

      // If the lower limit is NaN, then it is a single value
      if (isNaN(aLowerLimit)) aLowerLimit = parseFloat(a.split(' +')[0]);
      if (isNaN(bLowerLimit)) bLowerLimit = parseFloat(b.split(' +')[0]);

      return aLowerLimit - bLowerLimit;
    })
    .forEach((key) => {
      orderedKeys.push(key);
      orderedValues.push(normalizeCount(inData.continuousMap[key]));
    });

  const { solidBar, hatchedBar, labels } = toBars(orderedValues);
  const title = shortenTitle(inData.title);
  const subtitle = getSubTitle(inData);
  const data: Data[] = [
    {
      x: orderedKeys,
      y: solidBar,
      name: title,
      type: 'bar',
      showlegend: false,
      marker: {
        color: '#c31f3f',
        line: {
          color: '#616265',
          width: 1,
        },
      },
    },
    {
      // Hatched uncertainty band stacked on the solid bar
      x: orderedKeys,
      y: hatchedBar,
      name: 'Obfuscated Data',
      showlegend: false,
      type: 'bar',
      marker: {
        color: '#c31f3f',
        pattern: {
          shape: '/',
          size: 20,
          solidity: 0.5,
        },
        line: {
          color: '#616265',
          width: 1,
        },
      },
      text: labels,
      textposition: 'outside',
    },
  ];

  const layout: Partial<Layout> = {
    title: {
      text: title,
      subtitle: {
        text: subtitle,
      },
    },
    width: inData.chartWidth || 500,
    height: inData.chartHeight || 600,
    autosize: false,
    hovermode: false,
    bargap: 0.01,
    font: {
      family: 'Nunito Sans, sans-serif',
    },
    xaxis: {
      title: {
        text: inData.xaxisName,
      },
      automargin: true,
    },
    yaxis: {
      title: {
        text: inData.yaxisName,
      },
      automargin: true,
    },
    barmode: 'stack',
  };

  return {
    data,
    layout,
    meta: {
      isCategorical: false,
      unformatedTitle: inData.title,
      conceptPath: inData.conceptPath,
    },
  };
}
