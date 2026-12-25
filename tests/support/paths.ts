/** Globs for the API paths that tests mock most often. */
export const searchResultPath = '*/**/picsure/dictionary/concepts?page_number=0&page_size=10';
export const searchResultPathForSampleIds =
  '*/**/picsure/dictionary/concepts?page_number=0&page_size=10000';
export const facetResultPath = '*/**/picsure/dictionary/facets';
export const countResultPath = '*/**/picsure/hpds/auth/query/sync';
export const openCountResultPath = '*/**/picsure/hpds/open/query/sync';
export const conceptsDetailPath = '*/**/picsure/dictionary/concepts/detail'; // + dataset
export const conceptHierarchyPath = '*/**/picsure/dictionary/concepts/hierarchy'; // + dataset
export const conceptTreePath = '*/**/picsure/dictionary/concepts/tree'; // + dataset
export const configurationPath = '*/**/picsure/operations/configuration';
