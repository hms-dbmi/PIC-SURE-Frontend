/** Saved datasets, as the operations service stores them, and its answers to an export. */
import type { MockQuery } from './cohort';
import { pathOf } from './catalog';
import { sampleId } from './ids';

/** What the service sends for one saved dataset. The query it holds is JSON in a string. */
export function datasetRecord(
  uuid: string,
  queryId: string,
  name: string,
  startTime: number,
  query: MockQuery,
) {
  return {
    uuid,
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
}
export type DatasetRecord = ReturnType<typeof datasetRecord>;

/** The query a saved dataset holds. */
export const savedQuery = (dataset: DatasetRecord): MockQuery =>
  (JSON.parse(dataset.query.query) as { query: MockQuery }).query;

const filter = (name: string, extra: object) => ({
  phenotypicFilterType: 'FILTER' as const,
  conceptPath: pathOf(name),
  not: false,
  ...extra,
});

let count = 0;
function sample(name: string, date: string, query: MockQuery): DatasetRecord {
  count += 1;
  return datasetRecord(sampleId(1, count), sampleId(2, count), name, Date.parse(date), {
    expectedResultType: 'DATAFRAME',
    genomicFilters: [],
    authorizationFilters: [],
    picsureId: null,
    id: null,
    ...query,
  });
}

/** Three active datasets, newest first, then an archived one. */
export const datasets: DatasetRecord[] = [
  sample('Current smokers with a heart attack', '2026-11-03T15:00:00Z', {
    select: [pathOf('phv00000502'), pathOf('phv00000503')],
    phenotypicClause: {
      operator: 'AND',
      not: false,
      phenotypicClauses: [
        filter('phv00000506', { values: ['Current'] }),
        filter('phv00000601', { values: ['Yes'] }),
      ],
    },
  }),
  sample('Severe sleep apnea', '2026-10-18T09:30:00Z', {
    expectedResultType: 'DATAFRAME_PFB',
    select: [pathOf('phv00122012'), pathOf('phv00122013')],
    phenotypicClause: filter('phv00122011', { min: 30 }),
  }),
  sample('Asthma in NHANES or CFS', '2026-08-27T18:45:00Z', {
    select: [pathOf('RIDAGEYR')],
    phenotypicClause: {
      operator: 'OR',
      not: false,
      phenotypicClauses: [
        filter('MCQ010', { values: ['Yes'] }),
        filter('phv00122014', { values: ['Yes'] }),
      ],
    },
  }),
  {
    ...sample('Old test, please ignore', '2026-05-02T12:00:00Z', {
      select: [],
      phenotypicClause: filter('phv00082641', { min: 200, max: 300 }),
    }),
    archived: true,
  },
];

/** An export the service has accepted, then finished. */
export const newDatasetResponse = {
  status: 'QUEUED',
  resourceID: process.env.VITE_RESOURCE_HPDS,
  resourceStatus: 'PENDING',
  picsureResultId: sampleId(3, 1),
  resourceResultId: sampleId(4, 1),
  resultMetadata: { picsureQueryId: sampleId(3, 1) },
  sizeInBytes: 0,
  startTime: 1746109996083,
  duration: 0,
  expiration: 0,
};
export const availableDatasetResponse = {
  ...newDatasetResponse,
  status: 'AVAILABLE',
  resourceStatus: 'SUCCESS',
  sizeInBytes: 1127,
  duration: 258,
};
