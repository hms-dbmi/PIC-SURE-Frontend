import { Picsure } from '#lib/api/paths.ts';
import { geneValues, geneValuesPage2, geneValuesPage3 } from '../../support/mock-data';
import {
  allTrees,
  concepts,
  consentOf,
  countFacets,
  detail,
  hierarchy,
  searchCatalog,
  studies,
  toSearchResult,
  tree,
  type CatalogSearch,
} from './catalog';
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
  const matching = searchCatalog((body ?? {}) as CatalogSearch);
  const content = matching.slice(number * size, (number + 1) * size).map(toSearchResult);
  const totalPages = Math.ceil(matching.length / size);
  const sort = { sorted: false, unsorted: true, empty: true };
  json(res, {
    content,
    number,
    size,
    sort,
    totalPages,
    totalElements: matching.length,
    numberOfElements: content.length,
    first: number === 0,
    last: number >= totalPages - 1,
    empty: content.length === 0,
    pageable: {
      pageNumber: number,
      pageSize: size,
      offset: number * size,
      paged: true,
      unpaged: false,
      sort,
    },
  });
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

// The dashboard reads a version out of a phs accession before comparing it with the consents.
const accessionOf = (study: (typeof studies)[number]) =>
  study.consent ? `${study.ref}.v1.p1.${study.consent}` : consentOf(study);

on('GET', `/${Picsure.Dashboard}`, ({ res }) => {
  json(res, {
    columns: [
      { label: 'Abbreviation', dataElement: 'abbreviation' },
      { label: 'Name', dataElement: 'name' },
      { label: 'Study Focus', dataElement: 'study_focus' },
      { label: 'Program', dataElement: 'program_name' },
      { label: 'Accession', dataElement: 'accession' },
      { label: 'Participants', dataElement: 'participants' },
      { label: 'Variables', dataElement: 'variables' },
      { label: 'Additional Information', dataElement: 'additional_info_link' },
    ],
    rows: studies.map((study, i) => ({
      dataset_id: String(i + 1),
      abbreviation: study.abbreviation,
      name: study.fullName,
      study_focus: study.focus.join(', '),
      program_name: study.program,
      accession: accessionOf(study),
      participants: study.participants.toLocaleString('en-US'),
      variables: concepts.filter((concept) => concept.study === study).length,
      additional_info_link: study.link,
    })),
  });
});

on('GET', `/${Picsure.DashboardDrawer}/:datasetId`, ({ params, res }) => {
  const study = studies[Number(params.datasetId) - 1];
  jsonOr404(
    res,
    study && {
      datasetId: Number(params.datasetId),
      studyFullname: study.fullName,
      studyAbbreviation: study.abbreviation,
      consentGroups: study.consent ? ['General Research Use (GRU)'] : [],
      studySummary: study.summary,
      studyFocus: study.focus,
      studyDesign: study.design,
      sponsor: study.sponsor,
    },
  );
});

/* --- Genes ---------------------------------------------------------------------------- */

const genes = [geneValues, geneValuesPage2, geneValuesPage3].flatMap(({ results }) => results);

on('GET', `/${Picsure.SearchValues}`, ({ query, res }) => {
  const page = Number(query.get('page') ?? 1);
  const size = Number(query.get('size') ?? 20);
  const search = (query.get('query') ?? '').toLowerCase();
  const matching = genes.filter((gene) => gene.toLowerCase().includes(search));
  json(res, {
    results: matching.slice((page - 1) * size, page * size),
    page,
    total: matching.length,
  });
});
