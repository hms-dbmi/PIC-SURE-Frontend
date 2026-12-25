/** API keys, as PSAMA lists them. None of them is a real credential. */
import type { ApiKeyMetadata, ApiKeyPage, ApiKeyType } from '#lib/admin/apiKeys/model.ts';
import { DAY, sampleId } from './ids';

/** How long a new key lasts, in days. */
export const TTL_DAYS: Record<ApiKeyType, number> = { USER: 30, PLATFORM: 365 };
export const daysFromNow = (days: number) => new Date(Date.now() + days * DAY).toISOString();

let count = 0;
export function apiKey(
  keyType: ApiKeyType,
  name: string | null,
  createdDaysAgo: number,
  extra: Partial<ApiKeyMetadata> = {},
): ApiKeyMetadata {
  count += 1;
  return {
    uuid: sampleId(6, count),
    displayPrefix: `mock${String(count).padStart(4, '0')}`,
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

export const activeKey = apiKey('USER', 'Alex Rivera', 3);
export const expiredKey = apiKey('USER', null, 40, { lastUsedAt: null });
export const revokedKey = apiKey('PLATFORM', 'Old dashboard', 300, {
  revokedAt: daysFromNow(-90),
  expiresAt: null,
});

/** Active, revoked, expired, unnamed and never-expiring keys, with two pages of user keys. */
export const apiKeys: ApiKeyMetadata[] = [
  activeKey,
  expiredKey,
  revokedKey,
  apiKey('PLATFORM', 'Terra integration', 40),
  apiKey('PLATFORM', 'Nightly pipeline', 200, { expiresAt: null }),
  apiKey('PLATFORM', 'Pilot project', 420),
  ...[null, 'Sam Chen', 'Priya Patel', null, 'Jordan Lee', 'Noor Haddad'].map((name, i) =>
    apiKey('USER', name, 5 + i * 3),
  ),
  apiKey('USER', 'Casey Morgan', 12, { revokedAt: daysFromNow(-2) }),
  ...['Robin Diaz', 'Taylor Kim', 'Morgan Wu'].map((name, i) => apiKey('USER', name, 35 + i * 5)),
];

/** One page of keys, newest first. */
export function apiKeyPage(keys: ApiKeyMetadata[], page = 0, size = 10): ApiKeyPage {
  return {
    keys: [...keys]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(page * size, (page + 1) * size),
    totalCount: keys.length,
    page,
    size,
  };
}

/** PSAMA's answer to a new key: the only time the whole key is sent. */
export function mintedKey(
  keyType: ApiKeyType,
  body = 'FAKE-TEST-FIXTURE-VALUE-0000000000000000000',
  uuid = sampleId(7, 1),
  expiresAt: string | null = null,
) {
  return {
    apiKey: `picsure_${keyType === 'USER' ? 'u' : 'p'}_${body}`,
    uuid,
    displayPrefix: body.slice(0, 8),
    keyType,
    expiresAt,
  };
}
