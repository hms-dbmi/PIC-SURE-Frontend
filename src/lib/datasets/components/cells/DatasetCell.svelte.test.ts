// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';

import type { DataSet, QueryVariant } from '#lib/api/picsure/datasets.ts';
import DatasetCell from '#lib/datasets/components/cells/DatasetCell.svelte';

const dataset = (variants: QueryVariant[]): DataSet => ({
  uuid: 'ds-1',
  user: 'user',
  name: 'Women 40 to 65',
  archived: false,
  metadata: {},
  query: null,
  sourceVersion: 'V3',
  queryId: 'q-1',
  startTime: '2026-11-18',
  rawStartTime: new Date(2026, 10, 18, 12).getTime(),
  status: 'AVAILABLE',
  variants,
});

const variant = (fields: Partial<QueryVariant>): QueryVariant => ({
  queryId: 'q-1',
  sample: false,
  resultType: 'DATAFRAME',
  ...fields,
});

afterEach(cleanup);

describe('dataset cell', () => {
  it('shows the saved date when no export ran under changed access', () => {
    render(DatasetCell, {
      dataset: dataset([variant({ lastRunTrigger: 'RESUBMIT' }), variant({})]),
    });

    expect(screen.getByText('Saved 18 Nov 2026')).toBeTruthy();
    expect(screen.queryByText(/Your access changed/)).toBeNull();
  });

  it('warns in place of the saved date when any export ran under changed access', () => {
    render(DatasetCell, {
      dataset: dataset([
        variant({ lastRunTrigger: 'FIRST_SUBMIT' }),
        variant({ sample: true, lastRunTrigger: 'CONSENT_CHANGE' }),
      ]),
    });

    expect(screen.getByTestId('dataset-access-changed-ds-1').textContent?.trim()).toBe(
      'Your access changed since the last export',
    );
    expect(screen.queryByText(/Saved/)).toBeNull();
  });
});
