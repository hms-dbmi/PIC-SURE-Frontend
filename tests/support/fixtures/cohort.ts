import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';
import type { PhenotypicClause, PhenotypicFilter, PhenotypicSubquery } from '#lib/query/query.ts';

/** A categorical dictionary entry named after the last segment of its path, in its first. */
export function searchResult(conceptPath: string): SearchResult {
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

export const phenotypicFilter = (
  conceptPath: string,
  fields: Partial<PhenotypicFilter> = {},
): PhenotypicFilter => ({
  type: 'PhenotypicFilter',
  phenotypicFilterType: 'FILTER',
  conceptPath,
  not: false,
  ...fields,
});

export const phenotypicGroup = (
  operator: 'AND' | 'OR',
  ...phenotypicClauses: PhenotypicClause[]
): PhenotypicSubquery => ({
  type: 'PhenotypicSubquery',
  not: false,
  operator,
  phenotypicClauses,
});
