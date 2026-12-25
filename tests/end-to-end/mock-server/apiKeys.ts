import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { Psama } from '#lib/api/paths.ts';
import type {
  ApiKeyMetadata,
  ApiKeyPage,
  ApiKeyType,
  MintedPlatformKey,
  PlatformKeyRequest,
} from '#lib/admin/apiKeys/model.ts';
import { json, on } from './router';
import { nextId } from './state';

const DAY = 24 * 60 * 60 * 1000;
const SESSION_SECONDS = 60 * 60;
const TTL_DAYS: Record<ApiKeyType, number> = { USER: 30, PLATFORM: 365 };
const daysFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const randomKeyBody = () => randomBytes(24).toString('hex');

function seedKey(
  keyType: ApiKeyType,
  name: string | null,
  createdDaysAgo: number,
  extra: Partial<ApiKeyMetadata> = {},
): ApiKeyMetadata {
  return {
    uuid: nextId(),
    displayPrefix: randomKeyBody().slice(0, 8),
    keyType,
    name,
    email: name && `${name.toLowerCase().replaceAll(/\W+/g, '.')}@example.org`,
    createdAt: daysFromNow(-createdDaysAgo),
    expiresAt: daysFromNow(TTL_DAYS[keyType] - createdDaysAgo),
    revokedAt: null,
    lastUsedAt: createdDaysAgo > 1 ? daysFromNow(-1) : null,
    ...extra,
  };
}

// Active, revoked, expired, unnamed and never-expiring keys, with enough user keys for two pages.
const keys: ApiKeyMetadata[] = [
  seedKey('PLATFORM', 'Terra integration', 40),
  seedKey('PLATFORM', 'Nightly pipeline', 200, { expiresAt: null }),
  seedKey('PLATFORM', 'Old dashboard', 300, { revokedAt: daysFromNow(-90) }),
  seedKey('PLATFORM', 'Pilot project', 420),
  ...['Alex Rivera', null, 'Sam Chen', 'Priya Patel', null, 'Jordan Lee', 'Noor Haddad'].map(
    (name, i) => seedKey('USER', name, i * 3),
  ),
  seedKey('USER', 'Casey Morgan', 12, { revokedAt: daysFromNow(-2) }),
  ...['Robin Diaz', null, 'Taylor Kim', 'Morgan Wu'].map((name, i) =>
    seedKey('USER', name, 35 + i * 5),
  ),
];

function mint(
  keyType: ApiKeyType,
  name: string | null,
  email: string | null,
  expiresAt: string | null,
): MintedPlatformKey {
  const body = randomKeyBody();
  const displayPrefix = body.slice(0, 8);
  const created = new Date().toISOString();
  const key = { uuid: nextId(), displayPrefix, keyType, expiresAt };
  keys.unshift({ ...key, name, email, createdAt: created, revokedAt: null, lastUsedAt: null });
  return { ...key, apiKey: `picsure_${keyType === 'USER' ? 'u' : 'p'}_${body}` };
}

const reject = (res: ServerResponse, message: string) => json(res, { message }, 400);

on('GET', `/${Psama.ApiKey.Admin}`, ({ query, res }) => {
  const page = Number(query.get('page') ?? 0);
  const size = Number(query.get('size') ?? 100);
  const keyType = query.get('keyType');
  const matching = keys
    .filter((key) => !keyType || key.keyType === keyType)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const answer: ApiKeyPage = {
    keys: matching.slice(page * size, (page + 1) * size),
    totalCount: matching.length,
    page,
    size,
  };
  json(res, answer);
});

on('POST', `/${Psama.ApiKey.Platform}`, ({ body, res }) => {
  const { name, email, expiresAt, neverExpires } = body as Partial<PlatformKeyRequest>;
  if (!name || !email) {
    reject(res, 'Platform keys require a name and a contact email.');
    return;
  }
  if (expiresAt && Date.parse(expiresAt) <= Date.now()) {
    reject(res, 'API key expiration must be in the future');
    return;
  }
  const expiry = neverExpires ? null : (expiresAt ?? daysFromNow(TTL_DAYS.PLATFORM));
  json(res, mint('PLATFORM', name, email, expiry));
});

on('PUT', `/${Psama.ApiKey.Admin}/:uuid/revoke`, ({ params, res }) => {
  const key = keys.find((k) => k.uuid === params.uuid);
  if (!key) {
    reject(res, 'API key not found by given ID.');
    return;
  }
  key.revokedAt ??= new Date().toISOString();
  json(res, key);
});

on('POST', `/${Psama.Open.ApiKey}`, ({ body, res }) => {
  const { name = null, email = null } = (body ?? {}) as { name?: string; email?: string };
  json(res, mint('USER', name, email, daysFromNow(TTL_DAYS.USER)));
});

// An unsigned token: the app only reads its claims, and nothing here verifies it.
on('POST', `/${Psama.Open.Session}`, ({ res }) => {
  const iat = Math.floor(Date.now() / 1000);
  const exp = iat + SESSION_SECONDS;
  const encode = (part: object) => Buffer.from(JSON.stringify(part)).toString('base64url');
  const jwt = [encode({ alg: 'none' }), encode({ sub: nextId(), iat, exp }), 'mock'].join('.');
  json(res, { token: `picsure_s_${jwt}`, expiresAt: new Date(exp * 1000).toISOString() });
});
