import { Picsure } from '#lib/api/paths.ts';
import {
  crossCounts,
  distributions,
  exportCsv,
  obfuscate,
  openCrossCounts,
  patientCount,
  type MockQuery,
} from '../../support/data/cohort';
import { datasetRecord, datasets, savedQuery } from '../../support/data/datasets';
import { VARIANT_ROWS, variantDataAggregate, variantDataFull } from '../../support/data/genomic';
import { json, on, text, type RouteContext } from './router';
import { nextId, state } from './state';

const queryOf = (body: unknown): MockQuery =>
  (body as { query?: MockQuery } | undefined)?.query ?? {};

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

for (const dataset of datasets) submitted.set(dataset.query.uuid, savedQuery(dataset));

const findDataset = (uuid: string) => state.datasets.find((d) => d.uuid === uuid);

on('GET', `/${Picsure.NamedDataSet}`, ({ res }) => json(res, state.datasets));

on('GET', `/${Picsure.NamedDataSet}/:uuid`, ({ params, res }) => {
  const found = findDataset(params.uuid);
  json(res, found ?? { error: 'dataset not found' }, found ? 200 : 404);
});

on('POST', `/${Picsure.NamedDataSet}`, ({ body, res }) => {
  const { queryId = nextId(), name = 'Untitled' } = body as { queryId?: string; name?: string };
  const created = datasetRecord(nextId(), queryId, name, Date.now(), submitted.get(queryId) ?? {});
  state.datasets.push(created);
  json(res, created);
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
