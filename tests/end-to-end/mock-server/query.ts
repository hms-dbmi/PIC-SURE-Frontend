import { Picsure } from '#lib/api/paths.ts';
import { variantDataAggregate, variantDataFull } from '../../support/mock-data';
import { pathOf } from './catalog';
import {
  crossCounts,
  distributions,
  exportCsv,
  obfuscate,
  openCrossCounts,
  patientCount,
  type MockQuery,
} from './cohort';
import { json, on, text, type RouteContext } from './router';
import { nextId, state, type Row } from './state';

const queryOf = (body: unknown): MockQuery =>
  (body as { query?: MockQuery } | undefined)?.query ?? {};

// How many rows both variant excerpt fixtures have.
const VARIANT_ROWS = variantDataAggregate.trim().split('\n').length - 1;

function answer({ body, res }: RouteContext, open: boolean) {
  const query = queryOf(body);
  switch (query.expectedResultType) {
    case 'COUNT':
      json(res, open ? obfuscate(patientCount(query, true)) : patientCount(query));
      return;
    case 'CROSS_COUNT':
    case 'OBSERVATION_CROSS_COUNT':
      json(res, open ? openCrossCounts(query) : crossCounts(query));
      return;
    case 'VARIANT_COUNT_FOR_QUERY':
      json(res, { count: query.genomicFilters?.length ? VARIANT_ROWS : 0 });
      return;
    case 'AGGREGATE_VCF_EXCERPT':
      text(res, variantDataAggregate);
      return;
    case 'VCF_EXCERPT':
      text(res, variantDataFull);
      return;
    default:
      json(res, {});
  }
}

on('POST', `/${Picsure.QuerySync}`, (context) => answer(context, false));
on('POST', `/${Picsure.QueryOpenSync}`, (context) => answer(context, true));

on('POST', `/${Picsure.Visualization.Distributions}`, ({ body, res }) => {
  json(res, distributions(queryOf(body), false));
});
on('POST', `/${Picsure.Visualization.DistributionsOpen}`, ({ body, res }) => {
  json(res, distributions(queryOf(body), true));
});

/* --- Exports -------------------------------------------------------------------------- */

const submitted = new Map<string, MockQuery>();

function submit(query: MockQuery): string {
  const id = nextId();
  submitted.set(id, query);
  return id;
}

on('POST', `/${Picsure.Query}`, ({ body, res }) => {
  json(res, { picsureResultId: submit(queryOf(body)), status: 'QUEUED', startTime: Date.now() });
});

on('GET', `/${Picsure.Query}/:id/status`, ({ params, res }) => {
  json(res, { picsureResultId: params.id, status: 'AVAILABLE' });
});

on('GET', `/${Picsure.Query}/:id/result`, ({ params, res }) => {
  text(res, exportCsv(submitted.get(params.id) ?? {}));
});

on('GET', `/${Picsure.Query}/:id/signed-url`, ({ res }) => {
  json(res, { signedUrl: 'https://example.invalid/mock-export/signed-url' });
});

/* --- Saved datasets ------------------------------------------------------------------- */

function saveDataset(queryId: string, name: string, startTime = Date.now()): Row {
  const query = submitted.get(queryId) ?? {};
  const created = {
    uuid: nextId(),
    name,
    archived: false,
    metadata: {},
    query: {
      uuid: queryId,
      startTime,
      status: 'AVAILABLE',
      query: JSON.stringify({ query }),
    },
    queries: [{ queryId, sample: !!query.sample, resultType: query.expectedResultType ?? null }],
  };
  state.datasets.push(created);
  return created;
}

const filter = (name: string, extra: object) => ({
  phenotypicFilterType: 'FILTER' as const,
  conceptPath: pathOf(name),
  not: false,
  ...extra,
});
const seed = (name: string, date: string, query: MockQuery) =>
  saveDataset(
    submit({
      expectedResultType: 'DATAFRAME',
      genomicFilters: [],
      authorizationFilters: [],
      ...query,
    }),
    name,
    Date.parse(date),
  );

seed('Current smokers with a heart attack', '2026-11-03T15:00:00Z', {
  select: [pathOf('phv00000502'), pathOf('phv00000503')],
  phenotypicClause: {
    operator: 'AND',
    not: false,
    phenotypicClauses: [
      filter('phv00000506', { values: ['Current'] }),
      filter('phv00000601', { values: ['Yes'] }),
    ],
  },
});
seed('Severe sleep apnea', '2026-10-18T09:30:00Z', {
  expectedResultType: 'DATAFRAME_PFB',
  select: [pathOf('phv00122012'), pathOf('phv00122013')],
  phenotypicClause: filter('phv00122011', { min: 30 }),
});
seed('Asthma in NHANES or CFS', '2026-08-27T18:45:00Z', {
  select: [pathOf('RIDAGEYR')],
  phenotypicClause: {
    operator: 'OR',
    not: false,
    phenotypicClauses: [
      filter('MCQ010', { values: ['Yes'] }),
      filter('phv00122014', { values: ['Yes'] }),
    ],
  },
});
seed('Old test, please ignore', '2026-05-02T12:00:00Z', {
  select: [],
  phenotypicClause: filter('phv00082641', { min: 200, max: 300 }),
}).archived = true;

const findDataset = (uuid: string) => state.datasets.find((d) => d.uuid === uuid);

on('GET', `/${Picsure.NamedDataSet}`, ({ res }) => json(res, state.datasets));

on('GET', `/${Picsure.NamedDataSet}/:uuid`, ({ params, res }) => {
  const found = findDataset(params.uuid);
  json(res, found ?? { error: 'dataset not found' }, found ? 200 : 404);
});

on('POST', `/${Picsure.NamedDataSet}`, ({ body, res }) => {
  const { queryId = nextId(), name = 'Untitled' } = body as { queryId?: string; name?: string };
  json(res, saveDataset(queryId, name));
});

on('PUT', `/${Picsure.NamedDataSet}/:uuid`, ({ params, body, res }) => {
  const found = findDataset(params.uuid);
  if (!found) {
    json(res, { error: 'dataset not found' }, 404);
    return;
  }
  const { name, archived } = body as { name?: string; archived?: boolean };
  if (name !== undefined) found.name = name;
  if (archived !== undefined) found.archived = archived;
  json(res, found);
});
