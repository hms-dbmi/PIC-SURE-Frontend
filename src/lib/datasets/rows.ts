import type { DataSet, QueryVariant } from '#lib/api/picsure/datasets.ts';

const formatNames = new Map<string | null, string>([
  ['DATAFRAME', 'Data frame (CSV)'],
  ['DATAFRAME_TIMESERIES', 'Time series'],
  ['DATAFRAME_PFB', 'PFB'],
]);

/** The formats a dataset has been exported in, one label per distinct format and sample flag. */
export function formatLabels(variants: readonly QueryVariant[]): string[] {
  const labels = variants.flatMap(({ resultType, sample }) => {
    const name = formatNames.get(resultType);
    if (!name) return [];
    return [sample ? `Sample · ${name}` : name];
  });
  return [...new Set(labels)];
}

const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'short' });

/** "7 Dec 2026" in local time, or '' when the dataset has no valid start time. */
export function savedDate({ rawStartTime }: Pick<DataSet, 'rawStartTime'>): string {
  const date = new Date(rawStartTime);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getDate()} ${monthFormat.format(date)} ${date.getFullYear()}`;
}
