import { QueryVersion, type DataSet } from '#lib/api/picsure/datasets.ts';
import type { SavedDatasetExport } from '#lib/explorer/export/export.svelte.ts';
import { createQuery } from '#lib/query/query.ts';

/** A saved V3 dataset with an empty query and no variants. */
export function makeDataSet(fields: Partial<DataSet> = {}): DataSet {
  return {
    sourceVersion: QueryVersion.V3,
    uuid: 'ds-uuid',
    user: 'me',
    name: 'saved cohort',
    archived: false,
    metadata: {},
    query: createQuery(),
    queryId: 'query-id',
    rawStartTime: 0,
    status: 'AVAILABLE',
    variants: [],
    ...fields,
  };
}

/** A saved dataset opened for export again, with 64 participants. */
export function makeSavedExport(fields: Partial<SavedDatasetExport> = {}): SavedDatasetExport {
  return {
    uuid: 'ds-uuid',
    name: 'saved cohort',
    query: createQuery({ select: ['\\phs1\\age\\'] }),
    participants: 64,
    ...fields,
  };
}
