import { Picsure } from '#lib/api/paths.ts';
import {
  allTrees,
  countFacets,
  detail,
  hierarchy,
  searchCatalog,
  searchPage,
  tree,
  type CatalogSearch,
} from '../../support/data/catalog';
import { dashboard, dashboardDrawer } from '../../support/data/dashboard';
import { genePage } from '../../support/data/genomic';
import { json, on } from './router';
import type { ServerResponse } from 'node:http';

const DEFAULT_DEPTH = 2;

function jsonOr404(res: ServerResponse, data: unknown) {
  if (data === undefined) json(res, { error: 'not found' }, 404);
  else json(res, data);
}

const asPath = (body: unknown) => (typeof body === 'string' ? body : '');
const asDepth = (query: URLSearchParams) => Number(query.get('depth') ?? DEFAULT_DEPTH);

on('POST', `/${Picsure.Concepts}`, ({ query, body, res }) => {
  const number = Number(query.get('page_number') ?? 0);
  const size = Math.max(1, Number(query.get('page_size') ?? 10));
  json(res, searchPage(searchCatalog((body ?? {}) as CatalogSearch), number, size));
});

on('POST', `/${Picsure.Facets}`, ({ body, res }) => {
  json(res, countFacets((body ?? {}) as CatalogSearch));
});

on('POST', `/${Picsure.Concept.Detail}/:dataset`, ({ params, body, res }) => {
  jsonOr404(res, detail(params.dataset, asPath(body)));
});

on('POST', `/${Picsure.Concept.Hierarchy}/:dataset`, ({ params, body, res }) => {
  jsonOr404(res, hierarchy(params.dataset, asPath(body)));
});

on('POST', `/${Picsure.Concept.Tree}/:dataset`, ({ params, query, body, res }) => {
  jsonOr404(res, tree(params.dataset, asPath(body), asDepth(query)));
});

on('GET', `/${Picsure.Concept.Tree}`, ({ query, res }) => {
  json(res, allTrees(asDepth(query)));
});

/* --- Dashboard ------------------------------------------------------------------------ */

on('GET', `/${Picsure.Dashboard}`, ({ res }) => json(res, dashboard));

on('GET', `/${Picsure.DashboardDrawer}/:datasetId`, ({ params, res }) => {
  jsonOr404(res, dashboardDrawer(params.datasetId));
});

/* --- Genes ---------------------------------------------------------------------------- */

on('GET', `/${Picsure.SearchValues}`, ({ query, res }) => {
  const page = Number(query.get('page') ?? 1);
  const size = Number(query.get('size') ?? 20);
  json(res, genePage(page, size, query.get('query') ?? ''));
});
