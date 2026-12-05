import { LOG_EVENT_TYPES, type LogEventType } from '#lib/telemetry/types.ts';

// Builds the audit event the /api/v1/log proxy forwards to pic-sure-logging.
//
// /api/v1/log is reachable by anyone, and the proxy adds the server's logging API key, so the
// browser's body is untrusted input. The event is rebuilt here from an allowlist of fields with
// fixed formats and lengths; nothing else in the body is forwarded. client_type is always
// "frontend", and the source IP and user agent come from this request, not from the body.
//
// The output matches pic-sure-logging's AuditEvent: top-level event fields, request details nested
// under `request`, and free-form detail under `metadata` / `error`. Identity fields the browser
// sends (user_id, user_email, roles, ...) are not forwarded: identity comes from the
// Authorization token only.
//
// `metadata` and `error` keep at most three levels: the record and two levels of objects or arrays
// inside it. Objects and arrays nested any deeper are dropped.

/** The largest request body the proxy reads; the browser's events are a few KB. */
export const MAX_EVENT_BYTES = 32 * 1024;

const ACTION = /^[A-Za-z][A-Za-z0-9_]*(?:[.-][A-Za-z0-9_]+)*$/;
const ACTION_MAX = 64;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Starts with a letter, so __proto__ and constructor-style keys can't get through.
const RECORD_KEY = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

const URL_MAX = 2048;
const USER_AGENT_MAX = 512;
const SRC_IP_MAX = 64;
const STUDY_MAX = 128;
const STRING_MAX = 1024;
const ARRAY_MAX = 50;
const RECORD_DEPTH_MAX = 2;
const METADATA_KEYS_MAX = 30;
const ERROR_KEYS_MAX = 20;
const DURATION_MAX_MS = 24 * 60 * 60 * 1000;

// Mirrors the logger's sanitizeLocation; repeated here because the body is not trusted to have
// gone through it.
const REDACTED_PARAMS = ['access_token', 'id_token', 'refresh_token', 'token', 'code'];

// C0 and C1 controls, the line and paragraph separators, and the bidi embedding, override and
// isolate controls, kept out of every forwarded string.
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

type Scalar = string | number | boolean | null;
type Value = Scalar | Value[] | { [key: string]: Value };
type AuditRecord = Record<string, Value>;

export interface AuditRequestInfo {
  url?: string;
  query_string?: string;
  referrer?: string;
  status?: number;
  bytes?: number;
  duration?: number;
  src_ip?: string;
  http_user_agent?: string;
}

export interface AuditEvent {
  event_type: LogEventType;
  action?: string;
  client_type: 'frontend';
  session_id?: string;
  request: AuditRequestInfo;
  metadata?: AuditRecord;
  error?: AuditRecord;
}

/** Why a body was not forwarded. Never holds the body's own strings, so the set stays bounded. */
export type AuditRejection =
  | 'not_an_object'
  | 'unknown_event_type'
  | `malformed_action:${LogEventType}`;

export interface RequestContext {
  srcIp?: string;
  userAgent?: string | null;
}

function isLogEventType(value: unknown): value is LogEventType {
  return LOG_EVENT_TYPES.some((type) => type === value);
}

function cleanString(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(UNSAFE_CHARS, '').slice(0, max);
  return cleaned.length ? cleaned : undefined;
}

function matching(value: unknown, pattern: RegExp, max = Infinity): string | undefined {
  return typeof value === 'string' && value.length <= max && pattern.test(value)
    ? value
    : undefined;
}

function integerIn(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : undefined;
}

// An absolute http(s) URL without credentials or fragment, and with token parameters redacted.
function cleanUrl(value: unknown): URL | undefined {
  if (typeof value !== 'string' || value.length > URL_MAX) return undefined;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined;
  url.username = '';
  url.password = '';
  url.hash = '';
  for (const param of REDACTED_PARAMS) {
    if (url.searchParams.has(param)) url.searchParams.set(param, 'redacted');
  }
  // Serialization percent-encodes control and non-ASCII characters, so only the length needs
  // rechecking.
  return url.toString().length <= URL_MAX ? url : undefined;
}

function cleanValue(value: unknown, depth: number, maxKeys: number): Value | undefined {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string') return value.replace(UNSAFE_CHARS, '').slice(0, STRING_MAX);
  if (Array.isArray(value)) {
    if (depth >= RECORD_DEPTH_MAX) return undefined;
    return value
      .slice(0, ARRAY_MAX)
      .map((item) => cleanValue(item, depth + 1, maxKeys))
      .filter((item) => item !== undefined);
  }
  if (typeof value === 'object') {
    if (depth >= RECORD_DEPTH_MAX) return undefined;
    return cleanRecord(value, maxKeys, depth + 1);
  }
  return undefined;
}

function cleanRecord(value: unknown, maxKeys: number, depth = 0): AuditRecord | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record: AuditRecord = {};
  let kept = 0;
  for (const [key, raw] of Object.entries(value)) {
    if (kept >= maxKeys) break;
    if (!RECORD_KEY.test(key)) continue;
    const cleaned = cleanValue(raw, depth, maxKeys);
    if (cleaned === undefined) continue;
    record[key] = cleaned;
    kept++;
  }
  return kept ? record : undefined;
}

function cleanStudies(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const studies = value
    .slice(0, ARRAY_MAX)
    .map((study) => cleanString(study, STUDY_MAX))
    .filter((study) => study !== undefined);
  return studies.length ? studies : undefined;
}

/**
 * Returns the event to forward, or why it can't be: the body is not an object, its event_type is
 * not one of LOG_EVENT_TYPES, or its action is malformed. Every other field that fails validation
 * is left out, not rejected.
 */
export function buildAuditEvent(
  body: unknown,
  context: RequestContext,
): AuditEvent | AuditRejection {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return 'not_an_object';
  const raw: Record<string, unknown> = { ...body };

  if (!isLogEventType(raw.event_type)) return 'unknown_event_type';
  let action: string | undefined;
  if (raw.action !== undefined) {
    action = matching(raw.action, ACTION, ACTION_MAX);
    if (!action) return `malformed_action:${raw.event_type}`;
  }

  const request: AuditRequestInfo = {};
  const url = cleanUrl(raw.url);
  if (url) {
    request.url = url.toString();
    if (url.search) request.query_string = url.search;
  }
  const referrer = cleanUrl(raw.referrer);
  if (referrer) request.referrer = referrer.toString();
  const status = integerIn(raw.status, 100, 599);
  if (status !== undefined) request.status = status;
  const bytes = integerIn(raw.bytes, 0, Number.MAX_SAFE_INTEGER);
  if (bytes !== undefined) request.bytes = bytes;
  const duration = integerIn(raw.duration, 0, DURATION_MAX_MS);
  if (duration !== undefined) request.duration = duration;
  const srcIp = cleanString(context.srcIp, SRC_IP_MAX);
  if (srcIp) request.src_ip = srcIp;
  const userAgent = cleanString(context.userAgent, USER_AGENT_MAX);
  if (userAgent) request.http_user_agent = userAgent;

  const event: AuditEvent = { event_type: raw.event_type, client_type: 'frontend', request };
  if (action) event.action = action;
  const sessionId = matching(raw.session_id, UUID);
  if (sessionId) event.session_id = sessionId;

  const metadata = cleanRecord(raw.metadata, METADATA_KEYS_MAX) ?? {};
  // The session id is only taken from the top-level field, which has to be a UUID.
  delete metadata.session_id;
  // A top-level field in the browser's event, which pic-sure-logging would drop.
  const studies = cleanStudies(raw.associated_study);
  if (studies) metadata.associated_study = studies;
  if (Object.keys(metadata).length) event.metadata = metadata;

  const error = cleanRecord(raw.error, ERROR_KEYS_MAX);
  if (error) event.error = error;

  return event;
}
