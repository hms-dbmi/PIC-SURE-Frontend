import type { DataSet, QueryVariant } from '#lib/api/picsure/datasets.ts';

const formatNames = new Map<string | null, string>([
  ['DATAFRAME', 'Data frame (CSV)'],
  ['DATAFRAME_TIMESERIES', 'Time series'],
  ['DATAFRAME_PFB', 'PFB'],
]);

/**
 * The formats a dataset has been exported in, one label per distinct format and sample flag, in a
 * fixed order: by format, full before sample.
 */
export function formatLabels(variants: readonly QueryVariant[]): string[] {
  return [...formatNames].flatMap(([resultType, name]) =>
    [false, true]
      .filter((sample) => variants.some((v) => v.resultType === resultType && v.sample === sample))
      .map((sample) => (sample ? `Sample · ${name}` : name)),
  );
}

const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'short' });

/** "7 Dec 2026" in local time, or '' when the dataset has no valid start time. */
export function savedDate({ rawStartTime }: Pick<DataSet, 'rawStartTime'>): string {
  const date = new Date(rawStartTime);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getDate()} ${monthFormat.format(date)} ${date.getFullYear()}`;
}
