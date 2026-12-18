import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { redirectingServer } from '../../../../../tests/support/redirectingServer.ts';

let mockEnv: Record<string, string | undefined> = {};

// Getters, so each test's mockEnv is read when the route runs rather than at import.
vi.mock('$app/env/private', () => ({
  get LOGGING_API_KEY() {
    return mockEnv.LOGGING_API_KEY;
  },
  get LOGGING_TARGET() {
    return mockEnv.LOGGING_TARGET;
  },
  get IDENTITY_TARGET() {
    return mockEnv.IDENTITY_TARGET;
  },
}));

const LOGGING_TARGET = 'http://localhost/picsure/logging/audit';
const IDENTITY_TARGET = 'http://localhost/psama/token/identity';

type Post = (typeof import('./+server'))['POST'];
let POST: Post;

function makeJwt(sub = 'user-1'): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256' })}.${encode({ sub })}.signature`;
}

function makeRequest(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('http://localhost/api/v1/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function makeEvent(request: Request, address = '198.51.100.1') {
  return { request, getClientAddress: () => address } as Parameters<Post>[0];
}

function post(headers: Record<string, string> = {}, address?: string) {
  return POST(makeEvent(makeRequest({ event_type: 'QUERY' }, headers), address));
}

// Answers the token check with `psama` and the logging service with 202.
function mockBackends(psama: { body?: unknown; status?: number } = {}) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
    if (String(url).endsWith('/token/identity')) {
      return Response.json(psama.body ?? {}, { status: psama.status ?? 200 });
    }
    return new Response('', { status: 202 });
  });
}

function callsTo(fetchSpy: ReturnType<typeof mockBackends>, path: string) {
  return fetchSpy.mock.calls.filter(([url]) => String(url).endsWith(path));
}

function forwarded(fetchSpy: ReturnType<typeof mockBackends>) {
  const calls = callsTo(fetchSpy, '/logging/audit');
  expect(calls).toHaveLength(1);
  const [, init] = calls[0];
  return { headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) };
}

async function result(response: Response) {
  expect(response.status).toBe(202);
  return (await response.json()).result;
}

describe('POST /api/v1/log', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ now: 1_000_000_000_000 });
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockEnv = { LOGGING_API_KEY: 'test-api-key-123' };
    // A fresh module per test, so caches, buckets and drop counts start empty.
    vi.resetModules();
    ({ POST } = await import('./+server'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('the event', () => {
    it('forwards the rebuilt event, with the address and user agent of the request', async () => {
      const fetchSpy = mockBackends();

      const response = await POST(
        makeEvent(
          makeRequest(
            {
              event_type: 'SEARCH',
              action: 'search.dictionary',
              client_type: 'api',
              caller: 'PYTHON_ADAPTER',
              src_ip: '10.0.0.1',
              user_email: 'someone@example.com',
              method: 'DELETE',
              url: 'https://picsure.example.com/explorer?search=age',
              metadata: { searchTerm: 'age', session_id: 'x' },
            },
            { 'User-Agent': 'Mozilla/5.0 (Test)' },
          ),
        ),
      );

      expect(await result(response)).toBe('accepted');
      expect(forwarded(fetchSpy).body).toEqual({
        event_type: 'SEARCH',
        action: 'search.dictionary',
        client_type: 'frontend',
        request: {
          url: 'https://picsure.example.com/explorer?search=age',
          query_string: '?search=age',
          src_ip: '198.51.100.1',
          http_user_agent: 'Mozilla/5.0 (Test)',
        },
        metadata: { searchTerm: 'age' },
      });
    });

    it('forwards without src_ip when the request bypassed httpd and has no address header', async () => {
      const fetchSpy = mockBackends();
      const event = {
        ...makeEvent(makeRequest({ event_type: 'QUERY' })),
        getClientAddress: () => {
          throw new Error('Address header was specified with ADDRESS_HEADER=X-Forwarded-For');
        },
      };

      expect(await result(await POST(event))).toBe('accepted');
      expect(forwarded(fetchSpy).body.request).toEqual({});
    });

    it.each([
      ['invalid JSON', 'not json'],
      ['an unknown event type', { event_type: 'LOGOUT' }],
      ['a malformed action', { event_type: 'QUERY', action: 'not an action' }],
      ['a body over 32 KB', { event_type: 'QUERY', metadata: { a: 'x'.repeat(33 * 1024) } }],
    ])('drops %s without calling anything', async (_case, body) => {
      const fetchSpy = mockBackends();

      expect(await result(await POST(makeEvent(makeRequest(body))))).toBe('dropped');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('drops a body whose declared size is over 32 KB without reading it', async () => {
      const fetchSpy = mockBackends();
      const request = makeRequest({ event_type: 'QUERY' }, { 'Content-Length': String(40_000) });
      const read = vi.spyOn(request, 'text');

      expect(await result(await POST(makeEvent(request)))).toBe('dropped');
      expect(read).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
    });
    it('drops a body whose stream fails, as adapter-node does past its body size limit', async () => {
      const fetchSpy = mockBackends();
      const request = makeRequest({ event_type: 'QUERY' });
      vi.spyOn(request, 'text').mockRejectedValue(
        new Error('Content-length of 600000 exceeds limit'),
      );

      expect(await result(await POST(makeEvent(request)))).toBe('dropped');
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });

  describe('identity', () => {
    it('is anonymous without a token, and PSAMA is not asked', async () => {
      const fetchSpy = mockBackends();

      await post();

      expect(callsTo(fetchSpy, '/token/identity')).toHaveLength(0);
      expect(forwarded(fetchSpy).headers).toEqual({
        'Content-Type': 'application/json',
        'X-API-Key': 'test-api-key-123',
        'X-Audit-Identity': 'anonymous',
      });
    });

    it.each([
      ['not a JWT', 'Bearer not-a-jwt'],
      ['not a bearer token', 'Basic dXNlcjpwYXNz'],
      ['over 8192 characters', `Bearer a.${'b'.repeat(8192)}.c`],
    ])('is rejected for a header that is %s, and PSAMA is not asked', async (_case, header) => {
      const fetchSpy = mockBackends();

      await post({ Authorization: header });

      expect(callsTo(fetchSpy, '/token/identity')).toHaveLength(0);
      const { headers } = forwarded(fetchSpy);
      expect(headers['X-Audit-Identity']).toBe('rejected');
      expect(headers).not.toHaveProperty('Authorization');
    });

    it.each([
      ['an open-access session token', `Bearer picsure_s_${makeJwt()}`],
      ['an API key', 'Bearer picsure_u_AbCd1234'],
    ])(
      'is withheld for %s, which goes to neither PSAMA nor the logging service',
      async (_case, header) => {
        const fetchSpy = mockBackends();

        await post({ Authorization: header });

        expect(callsTo(fetchSpy, '/token/identity')).toHaveLength(0);
        const { headers } = forwarded(fetchSpy);
        expect(headers['X-Audit-Identity']).toBe('withheld');
        expect(headers).not.toHaveProperty('Authorization');
      },
    );

    it.each([
      ['signed', { body: { verified: true, sub: 'user-1' } }, true],
      ['rejected', { body: { verified: false, sub: null } }, true],
      ['unverified', { status: 404 }, true],
      ['unverified', { status: 500 }, true],
    ])('is %s for PSAMA answer %j', async (identity, psama, forwardsToken) => {
      const fetchSpy = mockBackends(psama);
      const jwt = makeJwt();

      await post({ Authorization: `Bearer ${jwt}` });

      const [psamaCall] = callsTo(fetchSpy, '/token/identity');
      expect(psamaCall[0]).toBe(IDENTITY_TARGET);
      expect(JSON.parse(String(psamaCall[1]?.body))).toEqual({ token: jwt });
      const { headers } = forwarded(fetchSpy);
      expect(headers).toEqual({
        'Content-Type': 'application/json',
        'X-API-Key': 'test-api-key-123',
        'X-Audit-Identity': identity,
        ...(forwardsToken ? { Authorization: `Bearer ${jwt}` } : {}),
      });
    });

    it('forwards the token with a canonical Bearer prefix', async () => {
      const fetchSpy = mockBackends({ body: { verified: true, sub: 'user-1' } });
      const jwt = makeJwt();

      await post({ Authorization: `bearer ${jwt}` });

      expect(forwarded(fetchSpy).headers['Authorization']).toBe(`Bearer ${jwt}`);
    });

    it('forwards only the headers it builds, never the browser’s', async () => {
      const fetchSpy = mockBackends({ body: { verified: false, sub: null } });
      const jwt = makeJwt();

      await post({
        Authorization: `Bearer ${jwt}`,
        'X-Audit-Identity': 'verified',
        'X-API-Key': 'browser-key',
        Cookie: 'session=1',
        'X-Forwarded-For': '10.0.0.1',
      });

      expect(forwarded(fetchSpy).headers).toEqual({
        'Content-Type': 'application/json',
        'X-API-Key': 'test-api-key-123',
        'X-Audit-Identity': 'rejected',
        Authorization: `Bearer ${jwt}`,
      });
    });

    it('asks PSAMA once per token while the verdict is cached', async () => {
      const fetchSpy = mockBackends({ body: { verified: true, sub: 'user-1' } });

      await post({ Authorization: `Bearer ${makeJwt()}` });
      await post({ Authorization: `Bearer ${makeJwt()}` });

      expect(callsTo(fetchSpy, '/token/identity')).toHaveLength(1);
      expect(callsTo(fetchSpy, '/logging/audit')).toHaveLength(2);
    });

    it.each([
      'https://psama.example.com/token/identity',
      'http://127.0.0.1:9000/token/identity',
      'http://localhost:9000/token/identity',
      'http://[::1]:9000/token/identity',
    ])('verifies tokens at IDENTITY_TARGET %s', async (target) => {
      mockEnv.IDENTITY_TARGET = target;
      const fetchSpy = mockBackends({ body: { verified: true, sub: 'user-1' } });

      await post({ Authorization: `Bearer ${makeJwt()}` });

      expect(fetchSpy.mock.calls[0][0]).toBe(target);
      expect(forwarded(fetchSpy).headers['X-Audit-Identity']).toBe('signed');
    });

    it('refuses to send tokens over plain HTTP to a non-loopback IDENTITY_TARGET', async () => {
      mockEnv.IDENTITY_TARGET = 'http://psama.example.com/token/identity';
      const fetchSpy = mockBackends();
      const jwt = makeJwt();

      await post({ Authorization: `Bearer ${jwt}` });

      expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([LOGGING_TARGET]);
      expect(forwarded(fetchSpy).headers['X-Audit-Identity']).toBe('unverified');
      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining('insecure IDENTITY_TARGET'),
      );
    });
  });

  describe('volume caps', () => {
    it('drops anonymous events past 60 from one address, then allows 2 a second', async () => {
      mockBackends();

      for (let i = 0; i < 60; i++) expect(await result(await post())).toBe('accepted');
      expect(await result(await post())).toBe('dropped');
      expect(await result(await post({}, '198.51.100.2'))).toBe('accepted');

      vi.advanceTimersByTime(500);
      expect(await result(await post())).toBe('accepted');
      expect(await result(await post())).toBe('dropped');
    });

    it('drops events past 200 across all addresses', async () => {
      mockBackends();

      for (let i = 0; i < 200; i++) {
        expect(await result(await post({}, `198.51.100.${i}`))).toBe('accepted');
      }
      expect(await result(await post({}, '203.0.113.1'))).toBe('dropped');
    });

    it('drops an uncached token over the address cap without asking PSAMA', async () => {
      const fetchSpy = mockBackends({ body: { verified: true, sub: 'user-1' } });
      for (let i = 0; i < 60; i++) await post();

      expect(await result(await post({ Authorization: `Bearer ${makeJwt()}` }))).toBe('dropped');
      expect(callsTo(fetchSpy, '/token/identity')).toHaveLength(0);
    });

    it('charges a cached signed token to its user, not to the address or global caps', async () => {
      mockBackends({ body: { verified: true, sub: 'user-1' } });
      const authorization = { Authorization: `Bearer ${makeJwt()}` };
      await post(authorization);
      for (let i = 0; i < 59; i++) await post();
      expect(await result(await post())).toBe('dropped');
      for (let i = 0; i < 140; i++) await post({}, `203.0.113.${i}`);
      expect(await result(await post({}, '192.0.2.1'))).toBe('dropped');

      for (let i = 0; i < 100; i++)
        expect(await result(await post(authorization))).toBe('accepted');
      expect(await result(await post(authorization))).toBe('dropped');
    });

    it('shares the user cap between tokens of the same user', async () => {
      mockBackends({ body: { verified: true, sub: 'user-1' } });
      const first = { Authorization: `Bearer ${makeJwt('a')}` };
      const second = { Authorization: `Bearer ${makeJwt('b')}` };
      await post(first);
      await post(second);

      for (let i = 0; i < 50; i++) await post(first);
      for (let i = 0; i < 50; i++) await post(second);

      expect(await result(await post(first))).toBe('dropped');
    });

    it('logs drops as one summary line a minute', async () => {
      mockBackends();
      for (let i = 0; i < 63; i++) await post();
      await POST(makeEvent(makeRequest('not json'), '198.51.100.9'));
      expect(console.warn).not.toHaveBeenCalled();

      vi.advanceTimersByTime(60_000);
      await post({}, '198.51.100.10');

      expect(console.warn).toHaveBeenCalledOnce();
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining('{"ip_limit":3,"invalid_json":1}'),
      );

      vi.advanceTimersByTime(60_000);
      await post({}, '198.51.100.10');
      expect(console.warn).toHaveBeenCalledOnce();
    });

    it('counts rejected events by reason and event type, never by what the browser sent', async () => {
      mockBackends();
      for (const body of [
        { event_type: 'LOGOUT' },
        { event_type: 'QUERY', action: 'not an action' },
        { event_type: 'QUERY', action: '../../etc' },
        { event_type: 'SEARCH', action: 'not an action' },
        ['QUERY'],
      ]) {
        await POST(makeEvent(makeRequest(body)));
      }

      vi.advanceTimersByTime(60_000);
      await post();

      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining(
          '{"unknown_event_type":1,"malformed_action:QUERY":2,"malformed_action:SEARCH":1,"not_an_object":1}',
        ),
      );
    });
  });

  describe('forwarding', () => {
    it('answers 202 accepted when the logging service fails', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('Server Error', { status: 500 }),
      );

      expect(await result(await post())).toBe('accepted');
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Upstream returned 500'));
    });

    it('answers 202 accepted when the logging service is unreachable', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('ECONNREFUSED'));

      expect(await result(await post())).toBe('accepted');
      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining('Network error'),
        expect.any(Error),
      );
    });

    it('does not follow a redirect from the logging service', async () => {
      vi.useRealTimers();
      const server = await redirectingServer();
      mockEnv.LOGGING_TARGET = server.url;
      mockEnv.IDENTITY_TARGET = 'http://127.0.0.1:1/token/identity';
      try {
        expect(await result(await post({ Authorization: `Bearer ${makeJwt()}` }))).toBe('accepted');
        expect(server.followed).toEqual([]);
        expect(console.error).toHaveBeenCalledWith(
          expect.stringContaining('Upstream redirected (307)'),
        );
      } finally {
        await server.close();
      }
    });

    it('sends no X-API-Key when LOGGING_API_KEY is not set', async () => {
      mockEnv = {};
      const fetchSpy = mockBackends();

      await post();

      expect(forwarded(fetchSpy).headers).not.toHaveProperty('X-API-Key');
      expect(console.error).toHaveBeenCalledWith(
        expect.stringContaining('Logging API Key not set'),
      );
    });

    it.each(['http://127.0.0.1:9000/picsure/logging/audit', 'https://logging.example.com/audit'])(
      'forwards to LOGGING_TARGET %s',
      async (target) => {
        mockEnv.LOGGING_TARGET = target;
        const fetchSpy = mockBackends();

        await post();

        expect(fetchSpy.mock.calls.map(([url]) => url)).toEqual([target]);
      },
    );

    it('refuses to forward over plain HTTP to a non-loopback LOGGING_TARGET', async () => {
      mockEnv.LOGGING_TARGET = 'http://logging.example.com/audit';
      const fetchSpy = mockBackends();

      expect(await result(await post({ Authorization: `Bearer ${makeJwt()}` }))).toBe('accepted');
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Refusing to forward'));
    });
  });
});
