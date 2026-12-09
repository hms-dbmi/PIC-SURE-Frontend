import { describe, expect, it } from 'vitest';

import { formatLabels } from '#lib/datasets/rows.ts';

describe('formatLabels', () => {
  it('names each exported format, prefixing samples', () => {
    expect(
      formatLabels([
        { queryId: 'a', sample: false, resultType: 'DATAFRAME' },
        { queryId: 'b', sample: true, resultType: 'DATAFRAME' },
        { queryId: 'c', sample: false, resultType: 'DATAFRAME_TIMESERIES' },
        { queryId: 'd', sample: true, resultType: 'DATAFRAME_PFB' },
      ]),
    ).toEqual(['Data frame (CSV)', 'Sample · Data frame (CSV)', 'Time series', 'Sample · PFB']);
  });

  it('lists formats in a fixed order whatever order the variants come in', () => {
    expect(
      formatLabels([
        { queryId: 'a', sample: true, resultType: 'DATAFRAME_PFB' },
        { queryId: 'b', sample: false, resultType: 'DATAFRAME_PFB' },
        { queryId: 'c', sample: false, resultType: 'DATAFRAME' },
      ]),
    ).toEqual(['Data frame (CSV)', 'PFB', 'Sample · PFB']);
  });

  it('is empty for a dataset with no variants', () => {
    expect(formatLabels([])).toEqual([]);
  });

  it('skips result types that are not export formats and repeats', () => {
    expect(
      formatLabels([
        { queryId: 'a', sample: false, resultType: 'COUNT' },
        { queryId: 'b', sample: false, resultType: null },
        { queryId: 'c', sample: false, resultType: 'DATAFRAME_PFB' },
        { queryId: 'd', sample: false, resultType: 'DATAFRAME_PFB' },
      ]),
    ).toEqual(['PFB']);
  });
});
