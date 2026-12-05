import { describe, it, expect } from 'vitest';
import { LOG_EVENT_TYPES } from '#lib/telemetry/types.ts';
import { buildAuditEvent, type RequestContext } from './auditEvent.ts';

const context = { srcIp: '203.0.113.7', userAgent: 'Mozilla/5.0 (Test)' };
const SESSION_ID = '0b4f3c4e-1d2a-4e5f-8a9b-0c1d2e3f4a5b';

// Built from code points so the invisible characters are visible in the source.
const RLO = String.fromCodePoint(0x202e);
const LRI = String.fromCodePoint(0x2066);
const LINE_SEPARATOR = String.fromCodePoint(0x2028);
const C1 = String.fromCodePoint(0x85);

// The rebuilt event, failing the test if the body is turned away.
function rebuilt(body: unknown, requestContext: RequestContext = context) {
  const event = buildAuditEvent(body, requestContext);
  if (typeof event === 'string') throw new Error(`rejected: ${event}`);
  return event;
}

function build(body: Record<string, unknown>) {
  return rebuilt({ event_type: 'ACTION', ...body });
}

describe('buildAuditEvent', () => {
  it('rebuilds a createLog-shaped event, keeping only allowlisted fields', () => {
    const event = rebuilt(
      {
        _time: '2026-12-04T00:00:00.000Z',
        event_type: 'DOWNLOAD',
        action: 'export.download_success',
        client_type: 'api',
        caller: 'PYTHON_ADAPTER',
        app: 'PIC-SURE',
        logged_in: true,
        user_id: 'someone',
        user_email: 'someone@example.com',
        user_id_provider: 'fence',
        roles: ['SUPER_ADMIN'],
        idp: 'google',
        hostname: 'evil.example.com',
        request_id: 'abc',
        method: 'DELETE',
        src_ip: '10.0.0.1',
        http_user_agent: 'from-body',
        session_id: SESSION_ID,
        url: 'https://picsure.example.com/explorer?search=age',
        query_string: '?ignored=1',
        referrer: 'https://picsure.example.com/',
        status: 200,
        bytes: 1024,
        duration: 350,
        metadata: { type: 'DATAFRAME', datasetId: 'abc-123' },
        associated_study: ['phs000001'],
        request: { method: 'DELETE', src_ip: '10.0.0.1' },
      },
      context,
    );

    expect(event).toEqual({
      event_type: 'DOWNLOAD',
      action: 'export.download_success',
      client_type: 'frontend',
      session_id: SESSION_ID,
      request: {
        url: 'https://picsure.example.com/explorer?search=age',
        query_string: '?search=age',
        referrer: 'https://picsure.example.com/',
        status: 200,
        bytes: 1024,
        duration: 350,
        src_ip: '203.0.113.7',
        http_user_agent: 'Mozilla/5.0 (Test)',
      },
      metadata: { type: 'DATAFRAME', datasetId: 'abc-123', associated_study: ['phs000001'] },
    });
  });

  it.each(LOG_EVENT_TYPES)('accepts event type %s', (eventType) => {
    expect(rebuilt({ event_type: eventType }).event_type).toBe(eventType);
  });

  it.each(['LOGOUT', 'action', 'AUTH ', '', 42, undefined])(
    'drops the event for event type %j',
    (eventType) => {
      expect(buildAuditEvent({ event_type: eventType }, context)).toBe('unknown_event_type');
    },
  );

  it.each([null, 'QUERY', [], ['QUERY'], 7])('drops a body that is not an object: %j', (body) => {
    expect(buildAuditEvent(body, context)).toBe('not_an_object');
  });

  // Actions sent by call sites on main, including the dynamic ones.
  it.each([
    'api.public_key.open_form',
    'api.docs_link_click',
    'auth.redirect_token_expired',
    'banner.feed_malformed_records',
    'client.error',
    'dataset.toggle_archived',
    'export.stepper.complete',
    'external_link.warning_shown',
    'facet.category_toggle',
    'filter.remove_unallowed',
    'login.redirect_dropped',
    'open_session.storage_failed',
    'page.navigate',
    'query.count_returned',
    'request.rate_limited',
    'search_result.hierarchy',
    'search_result.page_size_change',
    'tos.accept',
    'waf.captcha_loop',
  ])('accepts action %s', (action) => {
    expect(build({ action }).action).toBe(action);
  });

  it.each(['', 'has space', '.leading', 'trailing.', 'a..b', '1abc', 'a/b', 'a'.repeat(65), 3])(
    'drops the event for malformed action %j',
    (action) => {
      expect(buildAuditEvent({ event_type: 'QUERY', action }, context)).toBe(
        'malformed_action:QUERY',
      );
    },
  );

  it('keeps the event without an action', () => {
    expect(build({})).toEqual({
      event_type: 'ACTION',
      client_type: 'frontend',
      request: expect.any(Object),
    });
  });

  it('takes src_ip and the user agent from the request, never the body', () => {
    const event = rebuilt(
      { event_type: 'ACTION', src_ip: '10.0.0.1', http_user_agent: 'from-body' },
      {},
    );
    expect(event.request).toEqual({});
  });

  describe('URLs', () => {
    it('redacts token parameters and drops credentials and the fragment', () => {
      const event = build({
        url: 'https://user:pass@picsure.example.com/login/loading?code=abc&state=1#access_token=xyz',
      });
      expect(event.request.url).toBe(
        'https://picsure.example.com/login/loading?code=redacted&state=1',
      );
      expect(event.request.query_string).toBe('?code=redacted&state=1');
    });

    it.each(['javascript:alert(1)', 'data:text/html,hi', '/relative/path', 'not a url', 7])(
      'drops a non-http(s) URL: %j',
      (url) => {
        expect(build({ url, referrer: url }).request).not.toHaveProperty('url');
        expect(build({ url, referrer: url }).request).not.toHaveProperty('referrer');
      },
    );

    it('drops a URL over 2048 characters', () => {
      expect(build({ url: `https://example.com/${'a'.repeat(2048)}` }).request.url).toBeUndefined();
    });
  });

  describe('request numbers', () => {
    it.each([
      ['status', 99],
      ['status', 600],
      ['status', 200.5],
      ['status', '200'],
      ['bytes', -1],
      ['bytes', 1.5],
      ['bytes', Number.MAX_SAFE_INTEGER + 2],
      ['duration', -1],
      ['duration', 24 * 60 * 60 * 1000 + 1],
      ['duration', Infinity],
    ])('drops %s = %j', (field, value) => {
      expect(build({ [field]: value }).request).not.toHaveProperty(field);
    });

    it('keeps bytes and duration at their limits', () => {
      expect(
        build({ bytes: Number.MAX_SAFE_INTEGER, duration: 24 * 60 * 60 * 1000 }).request,
      ).toEqual({
        bytes: Number.MAX_SAFE_INTEGER,
        duration: 24 * 60 * 60 * 1000,
        src_ip: '203.0.113.7',
        http_user_agent: 'Mozilla/5.0 (Test)',
      });
    });
  });

  it('keeps session_id only when it is a UUID', () => {
    expect(build({ session_id: 'not-a-uuid' })).not.toHaveProperty('session_id');
    expect(build({ session_id: SESSION_ID.toUpperCase() }).session_id).toBe(
      SESSION_ID.toUpperCase(),
    );
  });

  describe('metadata and error', () => {
    it('strips control, line separator and bidi characters from strings', () => {
      const event = rebuilt(
        {
          event_type: 'ERROR',
          metadata: { message: `a\u0000b\nc${C1}d${LINE_SEPARATOR}e${RLO}f${LRI}g` },
          error: { message: `x\ty${RLO}z` },
        },
        { userAgent: `agent${RLO}\r\n` },
      );
      expect(event.metadata).toEqual({ message: 'abcdefg' });
      expect(event.error).toEqual({ message: 'xyz' });
      expect(event.request.http_user_agent).toBe('agent');
    });

    it('caps strings at 1024 characters and arrays at 50 items', () => {
      const event = build({
        metadata: { stack: 'x'.repeat(4000), ids: Array.from({ length: 80 }, (_, i) => i) },
      });
      expect(event.metadata?.stack).toHaveLength(1024);
      expect(event.metadata?.ids).toHaveLength(50);
    });

    it('drops keys that do not match the key pattern, including __proto__', () => {
      const body = JSON.parse(
        '{"event_type":"ACTION","metadata":{"__proto__":{"polluted":true},"constructor":1,"_x":1,"a-b":1,"ok_Key1":1}}',
      );
      const event = rebuilt(body);
      expect(event.metadata).toEqual({ constructor: 1, ok_Key1: 1 });
      expect(Object.getPrototypeOf(event.metadata)).toBe(Object.prototype);
    });

    it('drops metadata.session_id', () => {
      expect(
        build({ metadata: { session_id: SESSION_ID, filterType: 'categorical' } }).metadata,
      ).toEqual({
        filterType: 'categorical',
      });
      expect(build({ metadata: { session_id: SESSION_ID } })).not.toHaveProperty('metadata');
    });

    it('keeps three levels and drops anything nested deeper', () => {
      const event = build({
        metadata: {
          flat: 1,
          list: [1, [2, [3]], { a: { b: 1 } }],
          nested: { deeper: { kept: true, gone: { x: 1 }, list: [1] }, list: [1, [2]] },
        },
      });
      expect(event.metadata).toEqual({
        flat: 1,
        list: [1, [2]],
        nested: { deeper: { kept: true }, list: [1] },
      });
    });

    it.each([
      ['metadata', 30],
      ['error', 20],
    ] as const)('keeps at most %s keys in %s, also in nested records', (field, max) => {
      const many = Object.fromEntries(Array.from({ length: max + 10 }, (_, i) => [`k${i}`, i]));
      const event = build({ [field]: { ...many, nested: many } });
      expect(Object.keys(event[field] ?? {})).toHaveLength(max);
      const nested = build({ [field]: { nested: many } })[field]?.nested;
      expect(Object.keys(nested ?? {})).toHaveLength(max);
    });

    it('drops non-finite numbers', () => {
      expect(build({ metadata: { a: Infinity, b: NaN, c: null, d: false } }).metadata).toEqual({
        c: null,
        d: false,
      });
    });
  });

  describe('associated_study', () => {
    it('moves to metadata as cleaned strings of at most 128 characters', () => {
      const event = build({
        associated_study: ['phs000001.v1.p1', `phs${RLO}2`, 'x'.repeat(200), 7, ''],
        metadata: { associated_study: ['from metadata'] },
      });
      expect(event.metadata?.associated_study).toEqual([
        'phs000001.v1.p1',
        'phs2',
        'x'.repeat(128),
      ]);
      expect(event).not.toHaveProperty('associated_study');
    });

    it('keeps at most 50 studies', () => {
      const studies = Array.from({ length: 60 }, (_, i) => `phs${i}`);
      expect(build({ associated_study: studies }).metadata?.associated_study).toHaveLength(50);
    });
  });
});
