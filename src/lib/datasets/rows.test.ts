import { describe, expect, it } from 'vitest';

import { formatLabels, savedDate } from '#lib/datasets/rows.ts';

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

describe('savedDate', () => {
  it('reads as day, short month and year', () => {
    expect(savedDate({ rawStartTime: new Date(2026, 11, 7, 12).getTime() })).toBe('7 Dec 2026');
    expect(savedDate({ rawStartTime: new Date(2026, 8, 30, 12).getTime() })).toBe('30 Sep 2026');
  });

  it('is empty without a start time', () => {
    expect(savedDate({ rawStartTime: NaN })).toBe('');
  });
});
