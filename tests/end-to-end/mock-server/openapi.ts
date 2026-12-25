/** Short OpenAPI documents for the API page: enough operations to review the viewer with. */
import { Picsure } from '#lib/api/paths.ts';
import { json, on } from './router';

interface Operation {
  method: 'get' | 'post';
  path: string;
  tag: string;
  summary: string;
  body?: object;
  example: unknown;
}

const count = { query: { expectedResultType: 'COUNT', phenotypicClause: null, select: [] } };
const search = { search: 'blood pressure', facets: [] };

const services: { name: string; title: string; operations: Operation[] }[] = [
  {
    name: 'dictionary',
    title: 'PIC-SURE Dictionary',
    operations: [
      {
        method: 'post',
        path: '/concepts',
        tag: 'Concepts',
        summary: 'Search for variables',
        body: search,
        example: { totalElements: 1, content: [{ name: 'phv00000504' }] },
      },
      {
        method: 'post',
        path: '/facets',
        tag: 'Facets',
        summary: 'Count the matches for each facet',
        body: search,
        example: [{ name: 'dataset_id', facets: [{ name: 'phs000007', count: 2 }] }],
      },
      {
        method: 'get',
        path: '/dashboard',
        tag: 'Dashboard',
        summary: 'List the available studies',
        example: { columns: [], rows: [] },
      },
    ],
  },
  {
    name: 'hpds-query-service',
    title: 'PIC-SURE Authorized Queries',
    operations: [
      {
        method: 'post',
        path: '/query/sync',
        tag: 'Queries',
        summary: 'Run a query and wait for its answer',
        body: count,
        example: 4217,
      },
      {
        method: 'post',
        path: '/query',
        tag: 'Queries',
        summary: 'Start an export',
        body: { query: { ...count.query, expectedResultType: 'DATAFRAME' } },
        example: { picsureResultId: '11111111-1111-1111-1111-111111111111', status: 'QUEUED' },
      },
      {
        method: 'get',
        path: '/query/{queryId}/status',
        tag: 'Queries',
        summary: "Read an export's status",
        example: { status: 'AVAILABLE' },
      },
    ],
  },
  {
    name: 'hpds-open-access',
    title: 'PIC-SURE Open Queries',
    operations: [
      {
        method: 'post',
        path: '/query/sync',
        tag: 'Queries',
        summary: 'Run an aggregate query with obfuscated counts',
        body: count,
        example: '4217 ±3',
      },
    ],
  },
];

const content = (example: unknown) => ({
  'application/json': { schema: { type: 'object' }, example },
});

function toOperation({ path, tag, summary, body, example }: Operation) {
  const parameters = [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
    name,
    in: 'path',
    required: true,
    schema: { type: 'string' },
  }));
  return {
    tags: [tag],
    summary,
    parameters,
    ...(body && { requestBody: { required: true, content: content(body) } }),
    responses: { '200': { description: 'Success', content: content(example) } },
  };
}

on('GET', `/${Picsure.OpenApi}`, ({ res }) => {
  json(
    res,
    services.map(({ name, title }) => ({ name, title, url: `openapi/${name}` })),
  );
});

on('GET', `/${Picsure.OpenApi}/:service`, ({ params, res }) => {
  const service = services.find(({ name }) => name === params.service);
  if (!service) {
    json(res, { error: 'no such service' }, 404);
    return;
  }
  json(res, {
    openapi: '3.0.3',
    info: { title: service.title, version: '3.0.0', description: 'A sample from the mock server.' },
    paths: Object.fromEntries(
      service.operations.map((operation) => [
        operation.path,
        { [operation.method]: toOperation(operation) },
      ]),
    ),
  });
});
