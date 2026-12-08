import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/api/client.ts', () => ({ request: vi.fn() }));

import { request } from '#lib/api/client.ts';
import { ApiError } from '#lib/api/errors.ts';
import { registerSessionHooks, sessionHooks } from '#lib/api/sessionHooks.ts';
import {
  countVariants,
  getQueryResult,
  getQueryStatus,
  ExportStatusError,
  getSignedUrl,
  getVariantExcerpt,
  INTERACTIVE_WAIT_MS,
  runCount,
  runCrossCount,
  runSyncQuery,
  submitQuery,
  waitUntilReady,
} from '#lib/api/picsure/query.ts';
import type { QueryRequest } from '#lib/api/picsure/query.types.ts';

const respond = vi.mocked(request);
const query = { query: { expectedResultType: 'COUNT' } } as QueryRequest;

// A braced body: a returned function would run as a teardown, calling the mock after the test.
beforeEach(() => {
  respond.mockReset();
});

describe('runSyncQuery', () => {
  it('sends open-access queries to the aggregate endpoint', async () => {
    respond.mockResolvedValue(1);
    await runSyncQuery(query, { openEndpoint: true });
    await runSyncQuery(query);
    expect(respond.mock.calls.map(([path]) => path)).toEqual([
      'picsure/hpds/open/query/sync',
      'picsure/hpds/auth/query/sync',
    ]);
  });
});

describe('counts', () => {
  it('rejects a count that is not a number', async () => {
    respond.mockResolvedValue({ errorType: 'error', message: 'bad' });
    await expect(runCount(query)).rejects.toThrow('Invalid count response');
  });

  it('keeps numeric cross counts and leaves out the rest', async () => {
    respond.mockResolvedValue({ '\\a\\': 5, '\\b\\': '6267', '\\c\\': '12 ±3', '\\d\\': '' });
    await expect(runCrossCount(query)).resolves.toEqual({ '\\a\\': 5, '\\b\\': 6267 });
  });

  it('rejects a cross count that is not an object', async () => {
    respond.mockResolvedValue('error');
    await expect(runCrossCount(query)).rejects.toThrow('Invalid cross count response');
  });
});

describe('variant results', () => {
  it('reads the variant count', async () => {
    respond.mockResolvedValue({ count: 12 });
    await expect(countVariants(query)).resolves.toBe(12);
  });

  it("reads HPDS's string count for a query without genomic filters", async () => {
    respond.mockResolvedValue({ count: '0' });
    await expect(countVariants(query)).resolves.toBe(0);
  });

  it('rejects a count response without a number', async () => {
    respond.mockResolvedValue({ errorType: 'error', message: 'bad' });
    await expect(countVariants(query)).rejects.toThrow('Invalid variant count response');
  });

  it('rejects an excerpt that is not text', async () => {
    respond.mockResolvedValue({ errorType: 'error' });
    await expect(getVariantExcerpt(query)).rejects.toThrow('Invalid variant excerpt response');
  });
});

describe('export queries', () => {
  it('keeps only the status fields it understands', async () => {
    respond.mockResolvedValue({ picsureResultId: 'r1', status: 7, extra: true });
    await expect(getQueryStatus('r1')).resolves.toEqual({
      picsureResultId: 'r1',
      status: undefined,
    });
    expect(respond).toHaveBeenCalledWith('picsure/hpds/auth/query/r1/status', { auth: 'open' });
  });

  it("maps the last run's trigger and times, leaving out what it doesn't recognise", async () => {
    respond.mockResolvedValueOnce({
      status: 'AVAILABLE',
      lastRunTrigger: 'CONSENT_CHANGE',
      lastRunAt: 1796700000000,
      previousRunAt: 1793750400000,
    });
    await expect(getQueryStatus('r1')).resolves.toStrictEqual({
      picsureResultId: undefined,
      status: 'AVAILABLE',
      lastRunTrigger: 'CONSENT_CHANGE',
      lastRunAt: 1796700000000,
      previousRunAt: 1793750400000,
    });

    respond.mockResolvedValueOnce({
      status: 'AVAILABLE',
      lastRunTrigger: 'SOMETHING_NEW',
      lastRunAt: null,
      previousRunAt: '2026-11-04',
    });
    const status = await getQueryStatus('r1');
    expect([status.lastRunTrigger, status.lastRunAt, status.previousRunAt]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('fetches the result and the signed URL with GET and no body', async () => {
    respond.mockResolvedValue({ signedUrl: 'https://signed' });
    await getQueryResult('r1');
    await getSignedUrl('r1');
    expect(respond.mock.calls).toEqual([
      ['picsure/hpds/auth/query/r1/result', { auth: 'open', signal: expect.any(AbortSignal) }],
      ['picsure/hpds/auth/query/r1/signed-url', { auth: 'open', signal: expect.any(AbortSignal) }],
    ]);
  });

  it('answers null when the backend has no signed URL', async () => {
    respond.mockResolvedValue({ signedUrl: '' });
    await expect(getSignedUrl('r1')).resolves.toBeNull();
  });
});

describe('retries', () => {
  const notReady = new ApiError(409, 'http', { errorType: 'result_not_ready' }, '');
  const unavailable = new ApiError(503, 'http', { errorType: 'service_unavailable' }, '');

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function settle<T>(promise: Promise<T>): Promise<T> {
    promise.catch(() => {});
    await vi.runAllTimersAsync();
    return promise;
  }

  it('polls the status until a result that is not ready is ready, then reads it', async () => {
    respond
      .mockRejectedValueOnce(notReady)
      .mockResolvedValueOnce({ status: 'RUNNING' })
      .mockResolvedValueOnce({ status: 'AVAILABLE' })
      .mockResolvedValueOnce('a,b');
    await expect(settle(getQueryResult('r1'))).resolves.toBe('a,b');
    expect(respond.mock.calls.map(([path]) => path)).toEqual([
      'picsure/hpds/auth/query/r1/result',
      'picsure/hpds/auth/query/r1/status',
      'picsure/hpds/auth/query/r1/status',
      'picsure/hpds/auth/query/r1/result',
    ]);
  });

  it('waits for the status once more when the result could not be served, then reads it', async () => {
    respond
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValueOnce({ status: 'AVAILABLE' })
      .mockResolvedValueOnce({ signedUrl: 'https://s' });
    await expect(settle(getSignedUrl('r1'))).resolves.toBe('https://s');
  });

  it('gives up on a result that is still not ready after the interactive wait', async () => {
    respond.mockRejectedValueOnce(notReady).mockResolvedValue({ status: 'RUNNING' });
    let settled = false;
    const read = getQueryResult('r1').finally(() => (settled = true));
    read.catch(() => {});

    await vi.advanceTimersByTimeAsync(INTERACTIVE_WAIT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    await expect(read).rejects.toThrow(new ExportStatusError('RUNNING'));
  });

  it('gives up at the interactive wait even while a status request hangs', async () => {
    respond
      .mockRejectedValueOnce(notReady)
      .mockImplementation(
        (_path, options) =>
          new Promise((_resolve, reject) =>
            options?.signal?.addEventListener('abort', () => reject(options.signal?.reason)),
          ),
      );
    const read = getQueryResult('r1');
    read.catch(() => {});

    await vi.advanceTimersByTimeAsync(INTERACTIVE_WAIT_MS);

    await expect(read).rejects.toThrow(new ExportStatusError(undefined));
    expect(respond.mock.calls[1][1]?.signal?.aborted).toBe(true);
  });

  it('retries a submit the backend could not serve', async () => {
    respond.mockRejectedValueOnce(unavailable).mockResolvedValueOnce({ picsureResultId: 'r2' });
    await expect(settle(submitQuery(query))).resolves.toEqual({
      picsureResultId: 'r2',
      status: undefined,
    });
  });

  it('gives up on a submit after a few attempts', async () => {
    respond.mockRejectedValue(unavailable);
    await expect(settle(submitQuery(query))).rejects.toBe(unavailable);
    expect(respond).toHaveBeenCalledTimes(5);
  });

  it('does not retry other failures', async () => {
    const notFound = new ApiError(404, 'http', {}, '');
    respond.mockRejectedValue(notFound);
    await expect(settle(getQueryResult('r1'))).rejects.toBe(notFound);
    expect(respond).toHaveBeenCalledTimes(1);
  });

  describe('waiting for a result to be ready', () => {
    const signal = new AbortController().signal;

    it('polls past statuses that are not ready and 503s, and resolves with the ready status', async () => {
      respond
        .mockResolvedValueOnce({ status: 'QUEUED' })
        .mockRejectedValueOnce(unavailable)
        .mockResolvedValueOnce({ status: 'SUCCESS', lastRunTrigger: 'RESUBMIT' });
      await expect(settle(waitUntilReady('r1', signal))).resolves.toEqual({
        picsureResultId: undefined,
        status: 'SUCCESS',
        lastRunTrigger: 'RESUBMIT',
      });
      expect(respond).toHaveBeenCalledTimes(3);
    });

    it('stops at once at a failed query', async () => {
      respond.mockResolvedValue({ status: 'ERROR' });
      await expect(settle(waitUntilReady('r1', signal))).rejects.toThrow(
        new ExportStatusError('ERROR'),
      );
      expect(respond).toHaveBeenCalledOnce();
    });

    it('stops at once when the status request fails other than with a 503', async () => {
      const forbidden = new ApiError(403, 'http', {}, '');
      respond.mockResolvedValueOnce({ status: 'RUNNING' }).mockRejectedValue(forbidden);
      await expect(settle(waitUntilReady('r1', signal))).rejects.toBe(forbidden);
      expect(respond).toHaveBeenCalledTimes(2);
    });

    it('gives up with the last status after 15 polls when nothing caps the wait', async () => {
      respond.mockResolvedValue({ status: 'RUNNING' });
      await expect(settle(waitUntilReady('r1', signal))).rejects.toThrow(
        'Export not ready. Status: RUNNING',
      );
      expect(respond).toHaveBeenCalledTimes(15);
    });

    it('stops mid-wait when its signal aborts', async () => {
      const stop = new AbortController();
      respond.mockResolvedValue({ status: 'RUNNING' });
      const waiting = waitUntilReady('r1', stop.signal);
      waiting.catch(() => {});
      await vi.advanceTimersByTimeAsync(0);

      stop.abort();

      await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
      expect(vi.getTimerCount()).toBe(0);
      expect(respond).toHaveBeenCalledOnce();
    });
  });

  describe('once the session that started them ends', () => {
    const anonymous = sessionHooks();
    let ended: AbortController;

    beforeEach(() => {
      ended = new AbortController();
      registerSessionHooks({ ...anonymous, endSignal: () => ended.signal });
    });
    afterEach(() => {
      registerSessionHooks(anonymous);
    });

    it('sends no more submits, and aborts the one in flight', async () => {
      respond.mockRejectedValueOnce(unavailable).mockResolvedValue({ picsureResultId: 'r2' });
      const submitted = submitQuery(query);

      ended.abort();

      await expect(settle(submitted)).rejects.toMatchObject({ name: 'AbortError' });
      expect(respond).toHaveBeenCalledOnce();
      expect(respond.mock.calls[0][1]?.signal).toBe(ended.signal);
    });

    it('stops waiting for a result that is not ready', async () => {
      respond.mockRejectedValueOnce(notReady).mockResolvedValue({ status: 'RUNNING' });
      const read = getQueryResult('r1');
      await vi.advanceTimersByTimeAsync(0);
      expect(respond).toHaveBeenCalledTimes(2);

      ended.abort();

      await expect(settle(read)).rejects.toMatchObject({ name: 'AbortError' });
      expect(respond.mock.calls.map(([path]) => path)).toEqual([
        'picsure/hpds/auth/query/r1/result',
        'picsure/hpds/auth/query/r1/status',
      ]);
    });
  });
});
