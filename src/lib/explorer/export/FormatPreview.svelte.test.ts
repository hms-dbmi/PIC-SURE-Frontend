// @vitest-environment happy-dom

import { describe, it, expect, beforeEach } from 'vitest';
import { render, cleanup, screen, within } from '@testing-library/svelte';
import type { ComponentProps } from 'svelte';
import FormatPreview from '#lib/explorer/export/FormatPreview.svelte';

const VARIABLES = ['Body Mass Index (kg per m**2)', 'AGE', 'Sex', 'Smoking status'];

function renderPreview(props: Partial<ComponentProps<typeof FormatPreview>> = {}) {
  return render(FormatPreview, {
    resultType: 'DATAFRAME',
    variables: VARIABLES,
    participants: 1861,
    sample: false,
    ...props,
  });
}

function headers(table: HTMLElement) {
  return within(table)
    .getAllByRole('columnheader')
    .map((th) => th.textContent?.trim());
}

function bodyRows(table: HTMLElement) {
  return [...table.querySelectorAll('tbody tr')].map((tr) =>
    [...tr.querySelectorAll('td')].map((td) => td.textContent?.trim()),
  );
}

describe('FormatPreview', () => {
  beforeEach(() => cleanup());

  it('shows Patient ID, the first three variables and an ellipsis for CSV', () => {
    renderPreview();
    expect(headers(screen.getByRole('table'))).toEqual([
      'Patient ID',
      'Body Mass Index (kg per m**2)',
      'AGE',
      'Sex',
      '…',
    ]);
    expect(bodyRows(screen.getByRole('table'))).toEqual(
      ['1', '2', '3'].map((id) => [id, 'value', 'value', 'value', '']),
    );
  });

  it('shows the HPDS time series columns with rows built from the variables', () => {
    renderPreview({ resultType: 'DATAFRAME_TIMESERIES' });
    const table = screen.getByRole('table');
    expect(headers(table)).toEqual([
      'PATIENT_NUM',
      'CONCEPT_PATH',
      'NVAL_NUM',
      'TVAL_CHAR',
      'TIMESTAMP',
    ]);
    expect(bodyRows(table).map((row) => row[1])).toEqual([
      '\\…\\Body Mass Index (kg per m**2)\\',
      '\\…\\AGE\\',
      '\\…\\AGE\\',
    ]);
  });

  it('shows Patients and Data dictionary tables for PFB', () => {
    renderPreview({ resultType: 'DATAFRAME_PFB' });
    expect(screen.getByRole('heading', { name: 'Patients' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Data dictionary' })).toBeTruthy();
    const [patients, dictionary] = screen.getAllByRole('table');
    expect(headers(patients)).toEqual(['patient_id', 'Body Mass Index (kg per m**2)', 'AGE', '…']);
    expect(headers(dictionary)).toEqual(['concept_path', 'display', 'dataset', 'drs_uri']);
  });

  it('ends the sentence with the count and the amount', async () => {
    const { rerender } = renderPreview();
    const sentence = screen.getByTestId('format-preview-sentence');
    expect(sentence.textContent).toMatch(/1,861 participants \(full dataset\)\.$/);

    await rerender({ participants: 100, sample: true });
    expect(sentence.textContent).toMatch(/100 participants \(sample\)\.$/);
  });

  it('uses the singular for one participant', () => {
    renderPreview({ participants: 1 });
    expect(screen.getByTestId('format-preview-sentence').textContent).toMatch(
      /Values are placeholders\. 1 participant \(full dataset\)\.$/,
    );
  });

  it('leaves out the count when it is unknown', () => {
    renderPreview({ participants: undefined });
    const sentence = screen.getByTestId('format-preview-sentence').textContent;
    expect(sentence).toMatch(/Values are placeholders\.$/);
    expect(sentence).not.toMatch(/dataset\)/);
  });

  it('wraps every table in a horizontal scroller so long names cannot widen the page', () => {
    const longName = 'A'.repeat(300);
    renderPreview({ resultType: 'DATAFRAME_PFB', variables: [longName] });
    expect(screen.getAllByText(longName).length).toBeGreaterThan(0);
    const tables = screen.getAllByRole('table');
    expect(tables).toHaveLength(2);
    for (const table of tables) {
      expect(table.parentElement?.classList).toContain('overflow-x-auto');
    }
    // A grid or flex parent would otherwise let the card grow to the table's width.
    expect(screen.getByTestId('format-preview').classList).toContain('min-w-0');
  });
});
