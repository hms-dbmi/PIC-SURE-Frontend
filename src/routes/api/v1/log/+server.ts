import { IDENTITY_TARGET, LOGGING_API_KEY, LOGGING_TARGET } from '$app/env/private';
import type { RequestHandler } from './$types';
import { buildAuditEvent, MAX_EVENT_BYTES, type AuditRejection } from '#lib/server/auditEvent.ts';
import { createIdentityCheck, parseAuthorization } from '#lib/server/auditIdentity.ts';
import type { AuditIdentity } from '#lib/server/auditIdentity.ts';
import { clientAddress } from '#lib/server/clientAddress.ts';
import { createLimiter } from '#lib/server/rateLimit.ts';

const ACCEPTED = 202;

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

// Both targets receive the client's bearer token (and LOGGING_TARGET the X-API-Key), so only
// loopback destinations (the local mock-api or a same-host gateway) may use plaintext HTTP -
// anything else must be HTTPS so nothing on the network path can read them.
function isSecureTarget(target: string): boolean {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return false;
  }
  return url.protocol === 'https:' || LOOPBACK_HOSTNAMES.has(url.hostname);
}

const identityCheck = createIdentityCheck();

const userLimit = createLimiter({ perSecond: 10, burst: 100 });
const addressLimit = createLimiter({ perSecond: 2, burst: 60 });
const globalLimit = createLimiter({ perSecond: 20, burst: 200 });

type DropReason =
  | 'too_large'
  | 'invalid_json'
  | AuditRejection
  | 'user_limit'
  | 'ip_limit'
  | 'global_limit';

const SUMMARY_INTERVAL_MS = 60_000;
let drops: Partial<Record<DropReason, number>> = {};
let dropsSince = Date.now();

/**
 * Logs the drop counts as one line a minute, so a flood doesn't become a flood of log lines. The
 * line is written by the first request after the minute is up.
 */
function summarizeDrops() {
  if (Date.now() - dropsSince < SUMMARY_INTERVAL_MS) return;
  if (Object.keys(drops).length) {
    console.warn(
      `[log] Dropped events since ${new Date(dropsSince).toISOString()}: ${JSON.stringify(drops)}`,
    );
  }
  drops = {};
  dropsSince = Date.now();
}

function dropped(reason: DropReason): Response {
  drops[reason] = (drops[reason] ?? 0) + 1;
  return Response.json({ result: 'dropped' }, { status: ACCEPTED });
}

/**
 * Reads the body as JSON. A body adapter-node refuses, because it outgrew BODY_SIZE_LIMIT or its
 * Content-Length, counts as too large.
 */
async function readBody(
  request: Request,
): Promise<{ json: unknown } | 'too_large' | 'invalid_json'> {
  if (Number(request.headers.get('content-length')) > MAX_EVENT_BYTES) return 'too_large';
  let text: string;
  try {
    text = await request.text();
  } catch {
    return 'too_large';
  }
  if (Buffer.byteLength(text) > MAX_EVENT_BYTES) return 'too_large';
  try {
    return { json: JSON.parse(text) };
  } catch {
    return 'invalid_json';
  }
}

/**
 * Forwards one browser event to pic-sure-logging, always answering 202.
 *
 * A token PSAMA has already checked is limited per user. Everything else is limited per client
 * address and globally before PSAMA is asked, so a flood of made-up tokens never reaches it.
 * The outbound headers are built from scratch: nothing the browser sent is forwarded as a header
 * except a bearer JWT, whose claims pic-sure-logging trusts or keeps apart by the verdict. A value
 * that is not a JWT, or a PIC-SURE API or open-access key, is never forwarded. A redirect from the logging
 * service is not followed, because it would carry the token and API key somewhere else.
 */
export const POST: RequestHandler = async ({ request, getClientAddress }) => {
  summarizeDrops();
  if (!LOGGING_API_KEY) {
    console.error('[log] Logging API Key not set!');
  }

  const body = await readBody(request);
  if (body === 'too_large' || body === 'invalid_json') return dropped(body);

  const srcIp = clientAddress(getClientAddress);
  const event = buildAuditEvent(body.json, {
    srcIp,
    userAgent: request.headers.get('user-agent'),
  });
  if (typeof event === 'string') return dropped(event);

  const authorization = parseAuthorization(request.headers.get('Authorization'));
  const token = typeof authorization === 'string' ? undefined : authorization;
  const cached = token && identityCheck.cached(token);
  const user = cached?.identity === 'signed' ? cached.sub : undefined;
  if (user !== undefined) {
    if (!userLimit(user)) return dropped('user_limit');
  } else {
    if (!addressLimit(srcIp ?? 'unknown')) return dropped('ip_limit');
    if (!globalLimit('global')) return dropped('global_limit');
  }

  // Overridable for local dev, where nothing listens on localhost:80 - point these at the
  // mock-api server (or a real backend) instead. Unset in deployed environments, where httpd
  // on localhost routes both.
  const loggingTarget = LOGGING_TARGET || 'http://localhost/picsure/logging/audit';
  if (!isSecureTarget(loggingTarget)) {
    console.error(
      `[log] Refusing to forward to insecure LOGGING_TARGET (plaintext HTTP to a non-loopback host): ${loggingTarget}`,
    );
    return Response.json({ result: 'accepted' }, { status: ACCEPTED });
  }

  let identity: AuditIdentity;
  if (typeof authorization === 'string') {
    identity = authorization;
  } else if (cached) {
    identity = cached.identity;
  } else {
    const identityTarget = IDENTITY_TARGET || 'http://localhost/psama/token/identity';
    if (isSecureTarget(identityTarget)) {
      identity = (await identityCheck.verify(authorization, identityTarget)).identity;
    } else {
      console.error(
        `[log] Refusing to send tokens to insecure IDENTITY_TARGET (plaintext HTTP to a non-loopback host): ${identityTarget}`,
      );
      identity = 'unverified';
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Audit-Identity': identity,
  };
  if (LOGGING_API_KEY) {
    headers['X-API-Key'] = LOGGING_API_KEY;
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token.jwt}`;
  }

  try {
    const upstream = await fetch(loggingTarget, {
      method: 'POST',
      headers,
      body: JSON.stringify(event),
      redirect: 'manual',
    });

    if (upstream.status >= 300 && upstream.status < 400) {
      await upstream.body?.cancel();
      console.error(`[log] Upstream redirected (${upstream.status}), not followed`);
    } else if (!upstream.ok) {
      console.error(
        `[log] Upstream returned ${upstream.status}: ${await upstream.text().catch(() => '(no body)')}`,
      );
    }
    console.debug(`[log] Forwarded to logging service: ${upstream.status}`);
  } catch (err) {
    console.error('[log] Network error forwarding to logging service:', err);
  }

  return Response.json({ result: 'accepted' }, { status: ACCEPTED });
};
