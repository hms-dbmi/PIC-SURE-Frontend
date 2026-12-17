import { request } from '#lib/api/client.ts';
import { Picsure, PicsurePaths } from '#lib/api/paths.ts';
import type { QueryRequest, QueryStatus } from '#lib/api/picsure/query.types.ts';
import { isRecord } from '#lib/api/picsure/guards.ts';
import { ApiError } from '#lib/api/errors.ts';
import { withBackoff } from '#lib/utils/backoff.ts';

/**
 * Runs a query and resolves with HPDS's answer, whose shape depends on the expected result
 * type. HPDS reports some failures as a 200 with an `errorType`; callers check for those.
 */
export function runSyncQuery(
  query: QueryRequest,
  { openEndpoint = false, signal }: { openEndpoint?: boolean; signal?: AbortSignal } = {},
): Promise<unknown> {
  return request(PicsurePaths.syncQuery(openEndpoint), {
    method: 'POST',
    body: query,
    auth: 'open',
    signal,
  });
}

/** A COUNT query's patient count. */
export async function runCount(query: QueryRequest): Promise<number> {
  const count = await runSyncQuery(query);
  if (typeof count !== 'number') throw new Error('Invalid count response');
  return count;
}

// HPDS sends some counts as numeric strings, e.g. a variant count of "0" for a query without
// genomic filters
function toCount(value: unknown): number | undefined {
  const count = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof count === 'number' && Number.isFinite(count) ? count : undefined;
}

/**
 * A cross-count query's counts by concept path. Entries that aren't counts, such as the fields of
 * an HPDS error answer, are left out.
 */
export async function runCrossCount(query: QueryRequest): Promise<Record<string, number>> {
  const response = await runSyncQuery(query);
  if (!isRecord(response)) throw new Error('Invalid cross count response');
  const counts: Record<string, number> = {};
  for (const [conceptPath, value] of Object.entries(response)) {
    const count = toCount(value);
    if (count !== undefined) counts[conceptPath] = count;
  }
  return counts;
}

export async function countVariants(query: QueryRequest): Promise<number> {
  const response = await runSyncQuery(query);
  const count = isRecord(response) ? toCount(response.count) : undefined;
  if (count === undefined) throw new Error('Invalid variant count response');
  return count;
}

/** A tab-separated VCF excerpt, header line first. */
export async function getVariantExcerpt(query: QueryRequest): Promise<string> {
  const response = await runSyncQuery(query);
  if (typeof response !== 'string') throw new Error('Invalid variant excerpt response');
  return response;
}

/** Starts an asynchronous query, the first step of an export. */
export async function submitQuery(query: QueryRequest): Promise<QueryStatus> {
  return toQueryStatus(
    await retryUnavailable(() =>
      request(Picsure.Query, { method: 'POST', body: query, auth: 'open' }),
    ),
  );
}

export async function getQueryStatus(queryId: string): Promise<QueryStatus> {
  return toQueryStatus(await request(PicsurePaths.queryStatus(queryId), { auth: 'open' }));
}

/** The finished query's data file: CSV text, or the raw bytes of a binary format. */
export function getQueryResult(queryId: string): Promise<ArrayBuffer | string> {
  return readWhenReady(queryId, () =>
    request<ArrayBuffer | string>(PicsurePaths.queryResult(queryId), { auth: 'open' }),
  );
}

/** A signed URL that lets an external platform fetch the result, or null without one. */
export async function getSignedUrl(queryId: string): Promise<string | null> {
  const response = await readWhenReady(queryId, () =>
    request(PicsurePaths.querySignedUrl(queryId), { auth: 'open' }),
  );
  const signedUrl = isRecord(response) ? response.signedUrl : undefined;
  return typeof signedUrl === 'string' && signedUrl ? signedUrl : null;
}

const RETRY_ATTEMPTS = 5;
const RETRY_BASE_MS = 1000;
const RETRY_MAX_MS = 8000;

function isErrorType(e: unknown, status: number, errorType: string): boolean {
  return (
    e instanceof ApiError &&
    e.status === status &&
    isRecord(e.body) &&
    e.body.errorType === errorType
  );
}

const isUnavailable = (e: unknown) => isErrorType(e, 503, 'service_unavailable');
const isNotReady = (e: unknown) => isErrorType(e, 409, 'result_not_ready');

/** Retries a call the backend answered 503 `service_unavailable`, a few times with backoff. */
function retryUnavailable<T>(call: () => Promise<T>): Promise<T> {
  return withBackoff(call, RETRY_ATTEMPTS, RETRY_BASE_MS, RETRY_MAX_MS, isUnavailable);
}

const READY_ATTEMPTS = 15;
// About 30 s of backoff: how long a download or a PFB send waits for an export that isn't ready.
const INTERACTIVE_READY_ATTEMPTS = 7;
const READY_BASE_MS = 500;
const READY_MAX_MS = 60_000;

/** A query whose result will not be ready: it failed (`ERROR`), or the wait for it ran out. */
export class ExportStatusError extends Error {
  constructor(readonly status: string | undefined) {
    super(
      status === 'ERROR'
        ? `Export failed with status: ${status}`
        : `Export not ready${status ? `. Status: ${status}` : ''}`,
    );
  }
}

/**
 * Polls a query's status until its result is ready, and resolves with that status. A status that
 * is not ready yet, or a 503 `service_unavailable`, polls again with backoff, up to `attempts`
 * times, then rejects with an `ExportStatusError`. An `ERROR` status, any other failure, or
 * `current()` turning false stops at once.
 */
export function waitUntilReady(
  queryId: string,
  {
    attempts = READY_ATTEMPTS,
    current = () => true,
  }: { attempts?: number; current?: () => boolean } = {},
): Promise<QueryStatus> {
  return withBackoff(
    async () => {
      if (!current()) throw new Error(`Stopped waiting for query ${queryId}`);
      const status = await getQueryStatus(queryId);
      if (status.status === 'SUCCESS' || status.status === 'AVAILABLE') return status;
      throw new ExportStatusError(status.status);
    },
    attempts,
    READY_BASE_MS,
    READY_MAX_MS,
    (e) => isUnavailable(e) || (e instanceof ExportStatusError && e.status !== 'ERROR'),
  ).catch((e: unknown) => {
    throw isUnavailable(e) ? new ExportStatusError(undefined) : e;
  });
}

/**
 * Reads a query's result for someone waiting on it. A 409 `result_not_ready` or a 503
 * `service_unavailable` waits about 30 s for the status to report the result ready, then reads
 * once more.
 */
async function readWhenReady<T>(queryId: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (e) {
    if (!isNotReady(e) && !isUnavailable(e)) throw e;
  }
  await waitUntilReady(queryId, { attempts: INTERACTIVE_READY_ATTEMPTS });
  return read();
}

function toQueryStatus(response: unknown): QueryStatus {
  if (!isRecord(response)) return {};
  const { picsureResultId, status } = response;
  return {
    picsureResultId: typeof picsureResultId === 'string' ? picsureResultId : undefined,
    status: typeof status === 'string' ? status : undefined,
  };
}
