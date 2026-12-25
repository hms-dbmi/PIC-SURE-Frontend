/** Ready-made answers for the Explore and Discover pages, all taken from the catalog. */
import type { SearchResult } from '#lib/api/picsure/dictionary.types.ts';
import { conceptOf, countFacets, detail, hierarchy, searchPage } from './catalog';
import { distributions, openCrossCounts } from './cohort';

/**
 * A page of search results with one of each kind of variable. Tests pick rows by position:
 * 0-2 categorical, all in one study; 3-4 continuous; 5 categorical; 6 not filterable;
 * 7 in a study the user has no access to.
 */
export const searchResults = searchPage(
  [
    'MCQ160E',
    'MCQ010',
    'DMDEDUC2',
    'RIDAGEYR',
    'phv00000502',
    'phv00000506',
    'DPQ020',
    'phv00204623',
  ].map(conceptOf),
);

/** A variable's details, with the parts every catalog variable has. Only categorical ones have values. */
type VariableDetail = SearchResult & {
  description: string;
  values: string[];
  table: SearchResult;
  study: SearchResult;
};
/** The concept details of each row of `searchResults`. */
export const details = searchResults.content.map(
  ({ dataset, conceptPath }) => detail(dataset, conceptPath) as VariableDetail,
);

/** The path down to the first row of `searchResults`. */
export const hierarchyResponse = hierarchy(details[0].dataset, details[0].conceptPath)!;

/** Every facet category. The second has a facet with children. */
export const facetsResponse = countFacets({});
/** The same for a narrow search, which leaves some facets with no matches. */
export const facetsWithZeroCounts = countFacets({ search: 'heart attack' });

export const filteredOpenCounts = openCrossCounts({
  phenotypicClause: {
    phenotypicFilterType: 'FILTER',
    conceptPath: details[0].conceptPath,
    not: false,
    values: ['Yes'],
  },
});

const plotted = [details[0], details[2], details[3]];
const plotsQuery = {
  phenotypicClause: {
    operator: 'AND' as const,
    not: false,
    phenotypicClauses: plotted.map(({ conceptPath }) => ({
      phenotypicFilterType: 'FILTER' as const,
      conceptPath,
      not: false,
    })),
  },
};
/** Plots of rows 0 and 2 (categorical) and row 3 (continuous), with exact counts. */
export const plots = distributions(plotsQuery, false);
/** The same plots as open access sends them, with small counts hidden. */
export const openPlots = distributions(plotsQuery, true);

const denied = conceptOf('phv00204624');
/** A stored filter tree with one filter, on a study the user has no access to. */
export const deniedFilterTree = {
  uuid: 'root',
  operator: 'AND',
  children: [
    {
      uuid: 'denied-filter',
      id: denied.conceptPath,
      filterType: 'Categorical',
      displayType: 'restrict',
      variableName: denied.variable.display,
      allowFiltering: true,
      dataset: denied.study.ref,
      categoryValues: ['Yes'],
    },
  ],
};
