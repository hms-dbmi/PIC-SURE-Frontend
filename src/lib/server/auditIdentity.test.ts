import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createIdentityCheck, parseAuthorization, type BearerToken } from './auditIdentity.ts';
import { redirectingServer } from '../../../tests/support/redirectingServer.ts';

const TARGET = 'http://localhost/psama/token/identity';

function makeJwt(payload: Record<string, unknown> = {}): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({ sub: 'user-1', ...payload })}.signature`;
}

function bearer(payload?: Record<string, unknown>): BearerToken {
  const token = parseAuthorization(`Bearer ${makeJwt(payload)}`);
  if (typeof token === 'string') throw new Error(`not a bearer token: ${token}`);
  return token;
}

function psamaSays(body: unknown, status = 200) {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => Response.json(body, { status }));
}

describe('parseAuthorization', () => {
  it.each([null, ''])('is anonymous without a header (%j)', (header) => {
    expect(parseAuthorization(header)).toBe('anonymous');
  });

  it.each([
    'Basic dXNlcjpwYXNz',
    'Bearer not-a-jwt',
    'Bearer a.b',
    'Bearer a.b.c.d',
    'Bearer a.b.c extra',
    `Bearer a.${'b'.repeat(8192)}.c`,
  ])('rejects a header that is not a well-formed bearer JWT: %s', (header) => {
    expect(parseAuthorization(header)).toBe('rejected');
  });

  it('returns the token with a SHA-256 key that does not contain it', () => {
    const jwt = makeJwt();
    const token = parseAuthorization(`bearer ${jwt}`);
    expect(token).toEqual({
      jwt,
      key: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
  });
});

describe('createIdentityCheck', () => {
  let check: ReturnType<typeof createIdentityCheck>;

  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000_000_000 });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    check = createIdentityCheck();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('asks PSAMA with the JWT alone', async () => {
    const fetchSpy = psamaSays({ verified: true, expired: false, sub: 'user-1' });
    const token = bearer();

    await check.verify(token, TARGET);

    expect(fetchSpy).toHaveBeenCalledOnce();
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe(TARGET);
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ token: token.jwt });
  });

  it.each([
    [
      { verified: true, expired: false, sub: 'user-1' },
      200,
      { identity: 'verified', sub: 'user-1' },
    ],
    [{ verified: true, expired: true, sub: 'user-1' }, 200, { identity: 'expired', sub: 'user-1' }],
    [{ verified: false, expired: false }, 200, { identity: 'rejected' }],
    [{ verified: false, expired: true, sub: 'user-1' }, 200, { identity: 'rejected' }],
    [{}, 404, { identity: 'unverified' }],
    [{}, 500, { identity: 'unverified' }],
    [{}, 503, { identity: 'unverified' }],
    [{ verified: 'yes' }, 200, { identity: 'unverified' }],
    [{ verified: true }, 200, { identity: 'unverified' }],
    ['ok', 200, { identity: 'unverified' }],
  ])('PSAMA %j with status %i gives %j', async (body, status, verdict) => {
    psamaSays(body, status);
    expect(await check.verify(bearer(), TARGET)).toEqual(verdict);
  });

  it('is unverified when PSAMA is unreachable', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    expect(await check.verify(bearer(), TARGET)).toEqual({ identity: 'unverified' });
  });

  it('is unverified when PSAMA takes longer than a second', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    );

    const verdict = check.verify(bearer(), TARGET);
    await vi.advanceTimersByTimeAsync(1000);

    expect(await verdict).toEqual({ identity: 'unverified' });
  });

  it('is unverified when PSAMA redirects, and does not follow the redirect', async () => {
    vi.useRealTimers();
    const server = await redirectingServer({
      followedBody: { verified: true, expired: false, sub: 'user-1' },
    });
    try {
      expect(await check.verify(bearer(), server.url)).toEqual({ identity: 'unverified' });
      expect(server.followed).toEqual([]);
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('redirected (307)'));
    } finally {
      await server.close();
    }
  });

  it('warns about PSAMA trouble at most once a minute', async () => {
    psamaSays({}, 404);
    const warnSpy = vi.mocked(console.warn);

    await check.verify(bearer({ n: 1 }), TARGET);
    await check.verify(bearer({ n: 2 }), TARGET);
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('returned 404'));

    vi.advanceTimersByTime(60_000);
    await check.verify(bearer({ n: 3 }), TARGET);
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it('caches a verdict, so the next check needs no call', async () => {
    const fetchSpy = psamaSays({ verified: true, expired: false, sub: 'user-1' });
    const token = bearer();

    expect(check.cached(token)).toBeUndefined();
    await check.verify(token, TARGET);

    expect(check.cached(bearer())).toEqual({ identity: 'verified', sub: 'user-1' });
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it.each([
    [{ verified: true, expired: false }, 60 * 60_000],
    [{ verified: true, expired: true }, 5 * 60_000],
    [{ verified: false, expired: false }, 60_000],
  ])('keeps %j for %i ms', async (body, ttl) => {
    psamaSays(body);
    const token = bearer();
    await check.verify(token, TARGET);

    vi.advanceTimersByTime(ttl - 1);
    expect(check.cached(token)).toBeDefined();
    vi.advanceTimersByTime(1);
    expect(check.cached(token)).toBeUndefined();
  });

  it('reports a cached verified token as expired once its exp has passed', async () => {
    const fetchSpy = psamaSays({ verified: true, expired: false, sub: 'user-1' });
    const token = bearer({ exp: Date.now() / 1000 + 60 });
    await check.verify(token, TARGET);

    vi.advanceTimersByTime(59_999);
    expect(check.cached(token)?.identity).toBe('verified');
    vi.advanceTimersByTime(1);
    expect(check.cached(token)).toEqual({ identity: 'expired', sub: 'user-1' });
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it('keeps a verified token for its whole life, then as expired for 5 minutes, on one call', async () => {
    const fetchSpy = psamaSays({ verified: true, expired: false, sub: 'user-1' });
    const token = bearer({ exp: Date.now() / 1000 + 15 * 60 });
    await check.verify(token, TARGET);

    vi.advanceTimersByTime(15 * 60_000 - 1);
    expect(check.cached(token)?.identity).toBe('verified');
    vi.advanceTimersByTime(5 * 60_000);
    expect(check.cached(token)?.identity).toBe('expired');
    vi.advanceTimersByTime(1);
    expect(check.cached(token)).toBeUndefined();
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it('never caches unverified', async () => {
    const fetchSpy = psamaSays({}, 503);
    const token = bearer();

    await check.verify(token, TARGET);
    expect(check.cached(token)).toBeUndefined();
    await check.verify(token, TARGET);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('shares one PSAMA call between concurrent checks of the same token', async () => {
    const answers: ((response: Response) => void)[] = [];
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => new Promise((resolve) => answers.push(resolve)));

    const first = check.verify(bearer(), TARGET);
    const second = check.verify(bearer(), TARGET);
    const other = check.verify(bearer({ sub: 'user-2' }), TARGET);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    answers[0](Response.json({ verified: true, expired: false, sub: 'user-1' }));
    answers[1](Response.json({ verified: false, expired: false }));

    expect(await first).toEqual({ identity: 'verified', sub: 'user-1' });
    expect(await second).toEqual({ identity: 'verified', sub: 'user-1' });
    expect(await other).toEqual({ identity: 'rejected' });
  });

  it('holds at most 10,000 verdicts, dropping the oldest', async () => {
    psamaSays({ verified: false, expired: false });
    const first = bearer({ n: 0 });
    await check.verify(first, TARGET);
    for (let n = 1; n < 10_000; n++) await check.verify(bearer({ n }), TARGET);
    expect(check.cached(first)).toBeDefined();

    await check.verify(bearer({ n: 10_000 }), TARGET);

    expect(check.cached(first)).toBeUndefined();
    expect(check.cached(bearer({ n: 1 }))).toBeDefined();
  });
});
