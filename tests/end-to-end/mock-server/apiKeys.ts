import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { Psama } from '#lib/api/paths.ts';
import type {
  ApiKeyType,
  MintedPlatformKey,
  PlatformKeyRequest,
} from '#lib/admin/apiKeys/model.ts';
import { apiKeyPage, apiKeys, daysFromNow, mintedKey, TTL_DAYS } from '../../support/data/apiKeys';
import { json, on } from './router';
import { nextId } from './state';

const SESSION_SECONDS = 60 * 60;

const keys = structuredClone(apiKeys);

function mint(
  keyType: ApiKeyType,
  name: string | null,
  email: string | null,
  expiresAt: string | null,
): MintedPlatformKey {
  const minted = mintedKey(keyType, randomBytes(24).toString('hex'), nextId(), expiresAt);
  const { uuid, displayPrefix } = minted;
  const createdAt = new Date().toISOString();
  const owner = { name, email, createdAt, revokedAt: null, lastUsedAt: null };
  keys.unshift({ uuid, displayPrefix, keyType, expiresAt, ...owner });
  return minted;
}

const reject = (res: ServerResponse, message: string) => json(res, { message }, 400);

on('GET', `/${Psama.ApiKey.Admin}`, ({ query, res }) => {
  const page = Number(query.get('page') ?? 0);
  const size = Number(query.get('size') ?? 100);
  const keyType = query.get('keyType');
  const matching = keys.filter((key) => !keyType || key.keyType === keyType);
  json(res, apiKeyPage(matching, page, size));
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
