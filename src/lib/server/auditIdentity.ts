import { createHash } from 'node:crypto';

// Decides whose an audit event is before the /api/v1/log proxy forwards it. The browser's token is
// checked with PSAMA, which confirms the signature and reports expiry; the verdict goes to
// pic-sure-logging as X-Audit-Identity, and the token itself only when it may be genuine.

/** Sent as X-Audit-Identity. */
export type AuditIdentity = 'verified' | 'expired' | 'rejected' | 'unverified' | 'anonymous';

export interface BearerToken {
  /** The Authorization header as the browser sent it. */
  header: string;
  jwt: string;
  /** SHA-256 of the JWT, so the cache never holds a token. */
  key: string;
}

export interface Verdict {
  identity: Exclude<AuditIdentity, 'anonymous'>;
  /** PSAMA's subject, when PSAMA checked the signature. */
  sub?: string;
}

type CachedIdentity = Exclude<Verdict['identity'], 'unverified'>;

interface Entry {
  identity: CachedIdentity;
  sub?: string;
  until: number;
  /** When a verified token expires, from its exp claim. */
  expiresAt?: number;
}

const AUTHORIZATION_MAX = 8192;
const BEARER_JWT = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i;

const TTL_MS: Record<CachedIdentity, number> = {
  verified: 5 * 60_000,
  expired: 5 * 60_000,
  rejected: 60_000,
};
const CACHE_MAX = 10_000;
const TIMEOUT_MS = 1000;
const WARN_INTERVAL_MS = 60_000;

const UNVERIFIED: Verdict = { identity: 'unverified' };

/** A bearer JWT, or the identity to report when the header holds none. */
export function parseAuthorization(header: string | null): BearerToken | 'anonymous' | 'rejected' {
  if (!header) return 'anonymous';
  if (header.length > AUTHORIZATION_MAX) return 'rejected';
  const jwt = BEARER_JWT.exec(header)?.[1];
  if (!jwt) return 'rejected';
  return { header, jwt, key: createHash('sha256').update(jwt).digest('hex') };
}

// Read only once PSAMA has accepted the signature, so the claim can be trusted.
function expiresAt(jwt: string): number | undefined {
  try {
    const payload: unknown = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
    if (
      typeof payload === 'object' &&
      payload !== null &&
      'exp' in payload &&
      typeof payload.exp === 'number'
    ) {
      return payload.exp * 1000;
    }
  } catch {
    // No readable exp: the verdict lasts its normal TTL.
  }
  return undefined;
}

// PSAMA answers { verified, expired, sub }. Anything else counts as PSAMA trouble.
function toVerdict(body: unknown): Verdict {
  if (typeof body !== 'object' || body === null) return UNVERIFIED;
  if (!('verified' in body) || typeof body.verified !== 'boolean') return UNVERIFIED;
  if (!body.verified) return { identity: 'rejected' };
  if (!('expired' in body) || typeof body.expired !== 'boolean') return UNVERIFIED;
  const sub = 'sub' in body && typeof body.sub === 'string' ? body.sub : undefined;
  return { identity: body.expired ? 'expired' : 'verified', sub };
}

/**
 * The token check with its verdict cache. `cached` answers without a network call, so the caller
 * can apply rate limits before deciding whether to `verify`.
 */
export function createIdentityCheck() {
  const cache = new Map<string, Entry>();
  const inflight = new Map<string, Promise<Verdict>>();
  let lastWarnAt = -Infinity;

  // PSAMA trouble affects every uncached token, so it is reported at most once a minute.
  function warn(message: string) {
    if (Date.now() - lastWarnAt < WARN_INTERVAL_MS) return;
    lastWarnAt = Date.now();
    console.warn(`[log] ${message}; marking events unverified`);
  }

  async function ask(jwt: string, target: string): Promise<Verdict> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const response = await fetch(target, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: jwt }),
        signal: controller.signal,
      });
      if (!response.ok) {
        warn(`Token check returned ${response.status}`);
        return UNVERIFIED;
      }
      const verdict = toVerdict(await response.json());
      if (verdict === UNVERIFIED) warn('Token check returned an unexpected body');
      return verdict;
    } catch (err) {
      warn(`Token check failed: ${err instanceof Error ? err.name : 'error'}`);
      return UNVERIFIED;
    } finally {
      clearTimeout(timer);
    }
  }

  function remember(token: BearerToken, { identity, sub }: Verdict) {
    if (identity === 'unverified') return;
    cache.delete(token.key);
    const oldest = cache.keys().next();
    if (cache.size >= CACHE_MAX && !oldest.done) cache.delete(oldest.value);
    cache.set(token.key, {
      identity,
      sub,
      until: Date.now() + TTL_MS[identity],
      expiresAt: identity === 'verified' ? expiresAt(token.jwt) : undefined,
    });
  }

  function cached(token: BearerToken): Verdict | undefined {
    const entry = cache.get(token.key);
    if (!entry) return undefined;
    const now = Date.now();
    if (now >= entry.until) {
      cache.delete(token.key);
      return undefined;
    }
    if (entry.identity === 'verified' && entry.expiresAt !== undefined && now >= entry.expiresAt) {
      return { identity: 'expired', sub: entry.sub };
    }
    return { identity: entry.identity, sub: entry.sub };
  }

  /** Asks PSAMA, sharing one call between concurrent checks of the same token. */
  function verify(token: BearerToken, target: string): Promise<Verdict> {
    let pending = inflight.get(token.key);
    if (!pending) {
      pending = ask(token.jwt, target)
        .then((verdict) => {
          remember(token, verdict);
          return verdict;
        })
        .finally(() => inflight.delete(token.key));
      inflight.set(token.key, pending);
    }
    return pending;
  }

  return { cached, verify };
}
