import { describe, it, expect } from 'vitest';

import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';
import {
  createAnyRecordOfFilter,
  createCategoricalFilter,
  createGenomicFilter,
  createNumericFilter,
  createRequiredFilter,
  createSnpsFilter,
} from '#lib/query/filter.svelte.ts';
import type { PhenotypicClause, PhenotypicFilter } from '#lib/query/query.ts';
import { createQuery } from '#lib/query/query.ts';
import { queryToFilterTree, type ConceptLookup } from '#lib/query/restore.ts';
import {
  buildCohortTree,
  formatCondition,
  genomicChips,
  type TreeBranch,
} from '#lib/datasets/cohortTree.ts';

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
  getConceptTree: async (_dataset, conceptPath) => ({
    ...searchResult(conceptPath),
    children: [searchResult(`${conceptPath}child\\`)],
  }),
  bypassConceptLookup: [],
};

const filter = (conceptPath: string, fields: Partial<PhenotypicFilter> = {}): PhenotypicFilter => ({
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

async function tree(
  phenotypicClause: PhenotypicClause | null,
  select: string[] = [],
): Promise<TreeBranch> {
  const filterTree = await queryToFilterTree(lookup, createQuery({ phenotypicClause }), []);
  return buildCohortTree(filterTree, [], select.map(searchResult));
}

const branch = (root: TreeBranch, ...labels: string[]) =>
  labels.reduce<TreeBranch | undefined>(
    (node, label) => node?.branches.find((child) => child.label === label),
    root,
  );

describe('formatCondition', () => {
  const age = searchResult('\\phs1\\demographics\\AGE\\');

  it('words numeric ranges', () => {
    expect(formatCondition(createNumericFilter(age, '40', '65')).short).toBe('40 to 65');
    expect(formatCondition(createNumericFilter(age, '30')).short).toBe('> 30');
    expect(formatCondition(createNumericFilter(age, undefined, '10')).short).toBe('< 10');
  });

  it('shows one categorical value as is and several as a count with the full list', () => {
    expect(formatCondition(createCategoricalFilter(age, ['Yes']))).toEqual({
      short: 'Yes',
      full: 'Yes',
    });
    expect(formatCondition(createCategoricalFilter(age, ['A', 'B', 'C']))).toEqual({
      short: '3 values',
      full: 'A, B, C',
    });
  });

  it('words required and any-value filters as "any value"', () => {
    expect(formatCondition(createRequiredFilter(age)).short).toBe('any value');
    expect(formatCondition(createCategoricalFilter(age, [])).short).toBe('any value');
  });

  it('words an any-record-of filter', () => {
    const anyRecord = createAnyRecordOfFilter(age, { ...age, children: [age] });
    expect(formatCondition(anyRecord).short).toBe('any record');
  });
});

describe('genomicChips', () => {
  it('names a gene filter by its genes, with consequence and frequency as its condition', () => {
    const gene = createGenomicFilter({
      Gene_with_variant: ['BRCA1'],
      Variant_consequence_calculated: ['missense'],
      Variant_frequency_as_text: ['rare'],
    });
    expect(genomicChips(gene)).toEqual([
      expect.objectContaining({
        label: 'BRCA1',
        condition: { short: 'missense, rare', full: 'missense, rare' },
      }),
    ]);
  });

  it('gives each SNP its own chip with its genotypes', () => {
    const snps = createSnpsFilter([
      { search: 'chr17,35269878,GT,A', constraint: '0/1' },
      { search: 'chr1,100,A,C', constraint: '1/1,0/1' },
    ]);
    expect(genomicChips(snps).map(({ label }) => label)).toEqual([
      'chr17,35269878,GT,A',
      'chr1,100,A,C',
    ]);
    expect(genomicChips(snps)[1]).toMatchObject({
      condition: { short: 'Homozygous, Heterozygous' },
    });
  });
});

describe('buildCohortTree', () => {
  it('keeps system fields at the top and variables in their study and category branches', async () => {
    const root = await tree(null, ['\\_consents\\', '\\phs1\\demographics\\SEX\\']);

    expect(root.items).toEqual([{ kind: 'variable', label: '_consents', path: '\\_consents\\' }]);
    expect(branch(root, 'phs1', 'demographics')?.items).toEqual([
      { kind: 'variable', label: 'SEX', path: '\\phs1\\demographics\\SEX\\' },
    ]);
  });

  it('shows a filtered exported variable once, as its filter, ahead of unfiltered ones', async () => {
    const age = '\\phs1\\demographics\\AGE\\';
    const root = await tree(filter(age, { min: 40, max: 65 }), [
      '\\phs1\\demographics\\SEX\\',
      age,
    ]);

    expect(branch(root, 'phs1', 'demographics')?.items).toEqual([
      expect.objectContaining({
        kind: 'filter',
        label: 'AGE',
        condition: expect.objectContaining({ short: '40 to 65' }),
      }),
      expect.objectContaining({ kind: 'variable', label: 'SEX' }),
    ]);
  });

  it("matches a filter to its exported variable however the path's backslashes are escaped", async () => {
    const root = await tree(filter('\\\\phs1\\\\demo\\\\AGE\\\\', { min: 30 }), [
      '\\phs1\\demo\\AGE\\',
    ]);

    expect(branch(root, 'phs1', 'demo')?.items).toEqual([
      expect.objectContaining({ kind: 'filter', label: 'AGE' }),
    ]);
  });

  it("labels a filter by its variable's display name and study, not its path", async () => {
    const age = '\\phs1\\demographics\\phv0001\\';
    concepts[age] = { display: 'Age at exam', studyAcronym: 'FHS' };
    const root = await tree(filter(age, { min: 30 }));

    expect(branch(root, 'phs1', 'demographics')?.items).toEqual([
      expect.objectContaining({ kind: 'filter', label: 'Age at exam', study: 'FHS · phs1' }),
    ]);
  });

  it("falls back to the path's last part for a filter without a variable name", async () => {
    const age = '\\phs1\\demographics\\phv0002\\';
    concepts[age] = { display: '', name: '' };
    const root = await tree(filter(age, { min: 30 }));

    expect(branch(root, 'phs1', 'demographics')?.items).toEqual([
      expect.objectContaining({ kind: 'filter', label: 'phv0002' }),
    ]);
  });

  it('places a filter on a variable that is not exported in its own branch', async () => {
    const root = await tree(filter('\\phs2\\labs\\GLUCOSE\\', { min: 126 }), [
      '\\phs1\\demographics\\SEX\\',
    ]);

    expect(branch(root, 'phs2', 'labs')?.items).toEqual([
      expect.objectContaining({ kind: 'filter', label: 'GLUCOSE' }),
    ]);
  });

  it('puts an OR group in the deepest branch holding all its filters', async () => {
    const root = await tree(
      group(
        'AND',
        filter('\\phs1\\demographics\\AGE\\', { min: 30 }),
        group(
          'OR',
          filter('\\phs1\\labs\\questionnaire\\DIABETES\\', { values: ['Yes'] }),
          filter('\\phs1\\labs\\GLUCOSE\\', { min: 126 }),
        ),
      ),
    );

    expect(branch(root, 'phs1', 'labs')?.items).toEqual([
      {
        kind: 'group',
        operator: 'OR',
        items: [
          expect.objectContaining({ label: 'DIABETES' }),
          expect.objectContaining({ label: 'GLUCOSE' }),
        ],
      },
    ]);
    expect(branch(root, 'phs1', 'demographics')?.items).toHaveLength(1);
  });

  it('puts an OR group spanning studies at the top, with each filter naming its study', async () => {
    const root = await tree(
      group('OR', filter('\\phs1\\a\\AGE\\', { min: 1 }), filter('\\phs2\\b\\AGE\\', { min: 2 })),
    );

    expect(root.items).toEqual([
      {
        kind: 'group',
        operator: 'OR',
        items: [
          expect.objectContaining({ label: 'AGE', study: 'phs1' }),
          expect.objectContaining({ label: 'AGE', study: 'phs2' }),
        ],
      },
    ]);
    expect(root.branches).toEqual([]);
  });

  it('still lists the exported variables when the filters could not be loaded', () => {
    const root = buildCohortTree(undefined, [], [searchResult('\\phs1\\a\\X\\')]);

    expect(branch(root, 'phs1', 'a')?.items).toEqual([
      expect.objectContaining({ kind: 'variable', label: 'X' }),
    ]);
  });

  it('nests an AND group inside an OR group and merges groups with the same operator', async () => {
    const root = await tree(
      group(
        'AND',
        group(
          'AND',
          filter('\\phs1\\a\\X\\', { min: 1 }),
          group(
            'OR',
            filter('\\phs1\\a\\Y\\', { min: 2 }),
            group('OR', filter('\\phs1\\a\\Z\\', { min: 3 })),
            group(
              'AND',
              filter('\\phs1\\a\\V\\', { min: 4 }),
              filter('\\phs1\\a\\W\\', { min: 5 }),
            ),
          ),
        ),
      ),
    );

    expect(branch(root, 'phs1', 'a')?.items).toEqual([
      expect.objectContaining({ kind: 'filter', label: 'X' }),
      {
        kind: 'group',
        operator: 'OR',
        items: [
          expect.objectContaining({ label: 'Y' }),
          expect.objectContaining({ label: 'Z' }),
          {
            kind: 'group',
            operator: 'AND',
            items: [
              expect.objectContaining({ label: 'V' }),
              expect.objectContaining({ label: 'W' }),
            ],
          },
        ],
      },
    ]);
  });

  it('puts genomic filters under a Genomic branch after the studies', async () => {
    const filterTree = await queryToFilterTree(lookup, createQuery(), []);
    const root = buildCohortTree(
      filterTree,
      [createGenomicFilter({ Gene_with_variant: ['BRCA1'] })],
      [searchResult('\\phs1\\a\\X\\')],
    );

    expect(root.branches.map(({ label }) => label)).toEqual(['phs1', 'Genomic']);
    expect(branch(root, 'Genomic')?.items).toEqual([
      expect.objectContaining({
        label: 'BRCA1',
        condition: { short: 'any variant', full: 'any variant' },
      }),
    ]);
  });
});
