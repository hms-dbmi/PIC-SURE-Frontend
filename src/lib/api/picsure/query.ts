import { request } from '#lib/api/client.ts';
import { Picsure, PicsurePaths } from '#lib/api/paths.ts';
import type { QueryRequest, QueryStatus } from '#lib/api/picsure/query.types.ts';
import { toLastRun } from '#lib/api/picsure/lastRun.ts';
import { isRecord } from '#lib/api/picsure/guards.ts';
import { ApiError } from '#lib/api/errors.ts';
import { sessionHooks } from '#lib/api/sessionHooks.ts';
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

/**
 * Starts an asynchronous query, the first step of an export. Stops, rejecting with an abort, when
 * the session it started under ends.
 */
export async function submitQuery(query: QueryRequest): Promise<QueryStatus> {
  const signal = sessionHooks().endSignal();
  return toQueryStatus(
    await retryUnavailable(signal, () =>
      request(Picsure.Query, { method: 'POST', body: query, auth: 'open', signal }),
    ),
  );
}

export async function getQueryStatus(queryId: string, signal?: AbortSignal): Promise<QueryStatus> {
  return toQueryStatus(await request(PicsurePaths.queryStatus(queryId), { auth: 'open', signal }));
}

/** The finished query's data file: CSV text, or the raw bytes of a binary format. */
export function getQueryResult(queryId: string): Promise<ArrayBuffer | string> {
  return readWhenReady(queryId, (signal) =>
    request<ArrayBuffer | string>(PicsurePaths.queryResult(queryId), { auth: 'open', signal }),
  );
}

/** A signed URL that lets an external platform fetch the result, or null without one. */
export async function getSignedUrl(queryId: string): Promise<string | null> {
  const response = await readWhenReady(queryId, (signal) =>
    request(PicsurePaths.querySignedUrl(queryId), { auth: 'open', signal }),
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
function retryUnavailable<T>(signal: AbortSignal, call: () => Promise<T>): Promise<T> {
  return withBackoff(
    () => {
      signal.throwIfAborted();
      return call();
    },
    RETRY_ATTEMPTS,
    RETRY_BASE_MS,
    RETRY_MAX_MS,
    isUnavailable,
  );
}

/** How long a download or a PFB send waits for an export that is not ready before giving up. */
export const INTERACTIVE_WAIT_MS = 30_000;

const READY_ATTEMPTS = 15;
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

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}

/**
 * Polls a query's status until its result is ready, and resolves with that status. A status that
 * is not ready yet, or a 503 `service_unavailable`, polls again with backoff, up to 15 times or
 * until `maxWaitMs` has passed (aborting a status request still in flight), then rejects with the
 * last status. An `ERROR` status, or any other failure, rejects at once. Rejects with an abort
 * when `signal` aborts, even mid-wait.
 */
export async function waitUntilReady(
  queryId: string,
  signal: AbortSignal,
  maxWaitMs = Infinity,
): Promise<QueryStatus> {
  signal.throwIfAborted();
  const wait = new AbortController();
  const stop = () => wait.abort(signal.reason);
  signal.addEventListener('abort', stop, { once: true });
  const timer = Number.isFinite(maxWaitMs) ? setTimeout(() => wait.abort(), maxWaitMs) : undefined;
  let lastStatus: string | undefined;
  try {
    for (let attempt = 0; attempt < READY_ATTEMPTS; attempt++) {
      if (attempt > 0) {
        await sleep(Math.min(READY_BASE_MS * 2 ** (attempt - 1), READY_MAX_MS), wait.signal);
      }
      try {
        const status = await getQueryStatus(queryId, wait.signal);
        if (status.status === 'SUCCESS' || status.status === 'AVAILABLE') return status;
        if (status.status === 'ERROR') throw new ExportStatusError(status.status);
        lastStatus = status.status;
      } catch (e) {
        if (!isUnavailable(e)) throw e;
      }
    }
  } catch (e) {
    if (wait.signal.aborted && !signal.aborted) throw new ExportStatusError(lastStatus);
    throw e;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
  }
  throw new ExportStatusError(lastStatus);
}

/**
 * Reads a query's result for someone waiting on it. A 409 `result_not_ready` or a 503
 * `service_unavailable` waits up to `INTERACTIVE_WAIT_MS` for the status to report the result
 * ready, then reads once more. Stops, rejecting with an abort, when the session it started under
 * ends.
 */
async function readWhenReady<T>(
  queryId: string,
  read: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const signal = sessionHooks().endSignal();
  try {
    return await read(signal);
  } catch (e) {
    if (!isNotReady(e) && !isUnavailable(e)) throw e;
  }
  await waitUntilReady(queryId, signal, INTERACTIVE_WAIT_MS);
  return read(signal);
}

function toQueryStatus(response: unknown): QueryStatus {
  if (!isRecord(response)) return {};
  const { picsureResultId, status } = response;
  return {
    picsureResultId: typeof picsureResultId === 'string' ? picsureResultId : undefined,
    status: typeof status === 'string' ? status : undefined,
    ...toLastRun(response),
  };
}
