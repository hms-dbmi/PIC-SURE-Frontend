import { error } from '@sveltejs/kit';
import {
  CONFIG_API_KIND,
  type ConfigObject,
  type ConfigCache,
  type ConfigKind,
} from '#lib/config/resolve.ts';
import { Picsure, joinUrl } from '#lib/api/paths.ts';
import { CLIENT_TYPE_HEADERS } from '#lib/api/clientType.ts';
import { withBackoff } from '#lib/utils/backoff.ts';

const ORIGIN = import.meta.env?.VITE_ORIGIN;

const cached: ConfigCache = {
  settings: [],
  features: [],
  branding: [],
};
const freshUntil: Record<ConfigKind, number> = {
  features: 0,
  settings: 0,
  branding: 0,
};
const fetchingKind: Record<ConfigKind, Promise<ConfigObject[] | null> | null> = {
  features: null,
  settings: null,
  branding: null,
};
const CACHE_DURATION = 4 * 60 * 60 * 1000;
const FAILURE_COOLDOWN = 30 * 1000;

const MAX_RETRIES = Number(import.meta.env?.VITE_MAX_CONFIG_RETRIES ?? 3);
const INITIAL_DELAY = 5000;
const MAX_DELAY = 600000;

async function handleResponse(res: Response): Promise<ConfigObject[]> {
  if (!(res.ok || res.status === 422)) {
    error(res.status, await res.text());
  }

  const text = await res.text();
  const parsed = JSON.parse(text);
  if (!Array.isArray(parsed)) {
    throw new Error(`Expected an array of config rows, got ${typeof parsed}`);
  }
  return parsed;
}

async function fetchWithRetry(url: string, type: string): Promise<ConfigObject[] | null> {
  try {
    // +1 because MAX_RETRIES counts retries after the first attempt, not total attempts.
    return await withBackoff(
      () => fetch(url, { method: 'GET', headers: CLIENT_TYPE_HEADERS }).then(handleResponse),
      MAX_RETRIES + 1,
      INITIAL_DELAY,
      MAX_DELAY,
      (e, attempt) => {
        const status = (e as { status?: number })?.status;
        // 4xx (other than 408 Request Timeout / 429 Too Many Requests) won't succeed
        // on retry - it's a misconfigured request (e.g. a bad ?kind=), not a transient
        // failure, so don't burn the full backoff window on it.
        if (
          status !== undefined &&
          status >= 400 &&
          status < 500 &&
          status !== 408 &&
          status !== 429
        ) {
          return false;
        }
        console.warn(
          `Config ${type} (${url}) fetch failed on attempt ${attempt + 1}/${MAX_RETRIES + 1}, retrying...`,
          e,
        );
        return true;
      },
    );
  } catch (e) {
    console.error('Config failed with', e);
    return null;
  }
}

async function getConfigKind(kind: ConfigKind, force: boolean): Promise<void> {
  if (force && fetchingKind[kind]) {
    await fetchingKind[kind];
  }
  if (!force && Date.now() < freshUntil[kind]) {
    return;
  }

  if (!ORIGIN) {
    console.error(
      `Configuration cache hydration skipped for ${kind}: VITE_ORIGIN is not configured.`,
    );
    return;
  }

  // Chained once here, not per caller, so concurrent callers awaiting the same
  // in-flight fetch don't each re-log completion and re-run the cache write.
  if (fetchingKind[kind] === null) {
    console.log(`Attempting configuration cache hydration for ${kind}`);
    const configUrl = joinUrl(ORIGIN, Picsure.Configuration.Get);
    const errorMsg = `Configuration cache hydration failures: returned cached data for ${kind} might be defaults or outdated. Retrying after ${FAILURE_COOLDOWN / 1000} seconds.`;
    fetchingKind[kind] = (
      CONFIG_API_KIND[kind]
        ? fetchWithRetry(`${configUrl}?kind=${CONFIG_API_KIND[kind]}`, kind)
        : Promise.resolve([])
    )
      .then((results: ConfigObject[] | null) => {
        if (results === null) {
          freshUntil[kind] = Date.now() + FAILURE_COOLDOWN;
          console.error(errorMsg);
        } else {
          // Stamped on completion, not request, so backoff retries don't shorten
          // the cache's effective TTL.
          freshUntil[kind] = Date.now() + CACHE_DURATION;
          cached[kind] = results ?? [];
          console.log(`Configuration cache hydration complete for ${kind}`);
        }
        return results;
      })
      .catch(() => {
        console.error(errorMsg);
        return null;
      })
      .finally(() => (fetchingKind[kind] = null));
  }

  await fetchingKind[kind];
}

// A failed forced refresh leaves cached data as-is rather than clearing it.
export async function getConfig(force: boolean = false): Promise<ConfigCache> {
  await Promise.allSettled([
    getConfigKind('features', force),
    getConfigKind('settings', force),
    getConfigKind('branding', force),
  ]);
  return cached;
}
