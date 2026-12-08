// @vitest-environment happy-dom

import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/svelte';

import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';
import { createGenomicFilter, type Filter } from '#lib/query/filter.svelte.ts';
import { createQuery, type PhenotypicClause, type PhenotypicFilter } from '#lib/query/query.ts';
import { queryToFilterTree, type ConceptLookup } from '#lib/query/restore.ts';
import CohortTree from '#lib/datasets/components/CohortTree.svelte';

function searchResult(conceptPath: string): SearchResult {
  const parts = conceptPath.split('\\').filter(Boolean);
  return {
    conceptPath,
    dataset: parts[0],
    name: parts.at(-1) ?? conceptPath,
    display: parts.at(-1) ?? conceptPath,
    studyAcronym: '',
    description: '',
    allowFiltering: true,
    type: 'Categorical',
  };
}

/** Dictionary fields that differ from the path-derived defaults, by concept path. */
const concepts: Record<string, Partial<SearchResult>> = {};

const lookup: ConceptLookup = {
  getConceptDetails: async (conceptPath) => ({
    ...searchResult(conceptPath),
    ...concepts[conceptPath],
  }),
  getConceptTree: async (_dataset, conceptPath) => searchResult(conceptPath),
  bypassConceptLookup: [],
};

const filter = (conceptPath: string, fields: Partial<PhenotypicFilter>): PhenotypicFilter => ({
  type: 'PhenotypicFilter',
  phenotypicFilterType: 'FILTER',
  conceptPath,
  not: false,
  ...fields,
});

const group = (operator: 'AND' | 'OR', ...phenotypicClauses: PhenotypicClause[]) => ({
  type: 'PhenotypicSubquery' as const,
  not: false,
  operator,
  phenotypicClauses,
});

async function renderTree(
  phenotypicClause: PhenotypicClause | null,
  { select = [] as string[], genomicFilters = [] as Filter[] } = {},
) {
  const filterTree = await queryToFilterTree(lookup, createQuery({ phenotypicClause }), []);
  return render(CohortTree, { filterTree, genomicFilters, exports: select.map(searchResult) });
}

/** What a screen reader reads for each filter chip: its text without the aria-hidden badge. */
const filterChips = () =>
  screen.queryAllByTestId('dataset-filter-chip').map((chip) => {
    const spoken = chip.cloneNode(true) as HTMLElement;
    spoken.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
    return spoken.textContent?.trim();
  });

describe('CohortTree', () => {
  it('reads each filtered variable as "<variable> from <study>, filter: <condition>"', async () => {
    await renderTree(
      group(
        'AND',
        filter('\\phs1\\body\\BMI\\', { min: 30 }),
        filter('\\phs1\\demo\\AGE\\', { min: 40, max: 65 }),
        filter('\\phs1\\demo\\SMOKER\\', { values: ['Yes'] }),
        filter('\\phs1\\demo\\WEIGHT\\', { max: 10 }),
        filter('\\phs1\\demo\\HEIGHT\\', { phenotypicFilterType: 'REQUIRED' }),
      ),
    );

    expect(filterChips()).toEqual([
      'BMI from phs1, filter: > 30',
      'AGE from phs1, filter: 40 to 65',
      'SMOKER from phs1, filter: Yes',
      'WEIGHT from phs1, filter: < 10',
      'HEIGHT from phs1, filter: any value',
    ]);
  });

  it('shows several categorical values as a count, with the full list on hover and for screen readers', async () => {
    await renderTree(filter('\\phs1\\demo\\RACE\\', { values: ['Asian', 'Black', 'White'] }));

    const chip = screen.getByTestId('dataset-filter-chip');
    expect(chip).toHaveAttribute('title', 'RACE from phs1, filter: Asian, Black, White');
    expect(within(chip).getByText(', filter: Asian, Black, White')).toHaveClass('sr-only');
    expect(within(chip).getByText('3 values')).toHaveAttribute('aria-hidden', 'true');
  });

  it('keeps unfiltered variables as grey chips beside the filters, in their branch', async () => {
    await renderTree(filter('\\phs1\\demo\\AGE\\', { min: 30 }), {
      select: ['\\_consents\\', '\\phs1\\demo\\AGE\\', '\\phs1\\demo\\SEX\\'],
    });

    expect(
      screen.getAllByTestId('dataset-variable-chip').map((chip) => chip.textContent?.trim()),
    ).toEqual(['_consents', 'SEX']);
    expect(screen.getAllByTestId('dataset-filter-chip')).toHaveLength(1);
    expect(screen.getByText('phs1')).toBeInTheDocument();
    expect(screen.getByText('demo')).toBeInTheDocument();
  });

  it('shows a filter on a variable that is not exported', async () => {
    await renderTree(filter('\\phs2\\labs\\GLUCOSE\\', { min: 126 }), {
      select: ['\\phs1\\demo\\SEX\\'],
    });

    expect(screen.getByText('phs2')).toBeInTheDocument();
    expect(filterChips()).toEqual(['GLUCOSE from phs2, filter: > 126']);
  });

  it("names a filter by its variable's display name and study rather than its path", async () => {
    const path = '\\phs1\\demo\\phv0001\\';
    concepts[path] = { display: 'Age at exam', studyAcronym: 'FHS' };
    await renderTree(filter(path, { min: 30 }));

    expect(screen.getByTestId('dataset-filter-chip')).toHaveAttribute(
      'title',
      'Age at exam from FHS · phs1, filter: > 30',
    );
    expect(filterChips()).toEqual(['Age at exam from FHS · phs1, filter: > 30']);
  });

  it('shows an OR group as a labelled "Any of" group holding its filters', async () => {
    await renderTree(
      group(
        'OR',
        filter('\\phs1\\labs\\DIABETES\\', { values: ['Yes'] }),
        filter('\\phs1\\labs\\GLUCOSE\\', { min: 126 }),
      ),
    );

    const anyOf = screen.getByRole('group', { name: 'Any of' });
    expect(anyOf).toHaveClass('border-dashed');
    expect(within(anyOf).getAllByTestId('dataset-filter-chip')).toHaveLength(2);
  });

  it('nests an AND group inside an OR group', async () => {
    await renderTree(
      group(
        'OR',
        filter('\\phs1\\labs\\A\\', { min: 1 }),
        group(
          'AND',
          filter('\\phs1\\labs\\B\\', { min: 2 }),
          filter('\\phs1\\labs\\C\\', { min: 3 }),
        ),
      ),
    );

    const anyOf = screen.getByRole('group', { name: 'Any of' });
    const allOf = within(anyOf).getByRole('group', { name: 'All of' });
    expect(allOf).not.toHaveClass('border-dashed');
    expect(within(allOf).getAllByTestId('dataset-filter-chip')).toHaveLength(2);
  });

  it('shows genomic filters under a Genomic branch', async () => {
    await renderTree(null, {
      genomicFilters: [
        createGenomicFilter({
          Gene_with_variant: ['BRCA1'],
          Variant_consequence_calculated: ['missense'],
          Variant_frequency_as_text: ['rare'],
        }),
      ],
    });

    expect(screen.getByText('Genomic')).toBeInTheDocument();
    expect(screen.getByTestId('dataset-filter-chip')).toHaveAttribute(
      'title',
      'BRCA1, filter: missense, rare',
    );
  });

  it('says so when the dataset has neither filters nor variables', async () => {
    await renderTree(null);

    expect(screen.getByText('No filters or variables')).toBeInTheDocument();
  });
});
