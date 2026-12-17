import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const ENV_KEYS = [
  'VITE_ORIGIN',
  'VITE_API_CONFIG_FEATURES',
  'VITE_API_CONFIG_SETTINGS',
  'VITE_API_CONFIG_BRANDING',
  'VITE_MAX_CONFIG_RETRIES',
];

const savedEnv: Record<string, string | undefined> = {};

function jsonResponse(body: unknown) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    text: () => Promise.resolve(JSON.stringify(body)),
  };
}

async function loadConfigCache() {
  vi.resetModules();
  return import('#lib/config/server/cache.ts');
}

describe('configCache', () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'log').mockImplementation(() => {});
    for (const key of ENV_KEYS) {
      savedEnv[key] = import.meta.env[key];
    }
    import.meta.env.VITE_ORIGIN = 'http://origin.test';
    import.meta.env.VITE_API_CONFIG_FEATURES = 'ui:featureFlag';
    import.meta.env.VITE_API_CONFIG_SETTINGS = 'ui:setting';
    import.meta.env.VITE_API_CONFIG_BRANDING = 'ui:branding';
    // Kept low so a failing kind exhausts retries after a single attempt instead of
    // walking the real exponential backoff schedule.
    import.meta.env.VITE_MAX_CONFIG_RETRIES = '0';

    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) {
        delete import.meta.env[key];
      } else {
        import.meta.env[key] = savedEnv[key];
      }
    }
    vi.restoreAllMocks();
  });

  it('caches a kind that succeeds even though another kind fails', async () => {
    const featuresData = [{ name: 'FEATURE_A', value: 'true' }];
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('ui:featureFlag')) return Promise.resolve(jsonResponse(featuresData));
      return Promise.reject(new Error('network error'));
    });

    const { getConfig } = await loadConfigCache();

    const pending = getConfig();
    await vi.runAllTimersAsync();
    const result = await pending;

    expect(result.features).toEqual(featuresData);
    expect(result.settings).toEqual([]);
    expect(result.branding).toEqual([]);
  });

  it('identifies its config requests as the frontend', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]));

    const { getConfig } = await loadConfigCache();
    const pending = getConfig();
    await vi.runAllTimersAsync();
    await pending;

    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init.headers['X-Client-Type']).toBe('FRONTEND');
    }
  });

  it('retries only the kind that previously failed, leaving already-cached kinds alone', async () => {
    const featuresData = [{ name: 'FEATURE_A', value: 'true' }];
    let settingsAttempts = 0;
    fetchMock.mockImplementation((url: string) => {
      if (url.includes('ui:featureFlag')) return Promise.resolve(jsonResponse(featuresData));
      if (url.includes('ui:setting')) {
        settingsAttempts += 1;
        return Promise.reject(new Error('network error'));
      }
      return Promise.resolve(jsonResponse([]));
    });

    const { getConfig } = await loadConfigCache();

    const first = getConfig();
    await vi.runAllTimersAsync();
    await first;

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(settingsAttempts).toBe(1);

    vi.advanceTimersByTime(30_000);
    const second = getConfig();
    await vi.runAllTimersAsync();
    const result = await second;

    // features/branding are still fresh and shouldn't be re-fetched; settings failed
    // and its cooldown has passed, so it's retried.
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(settingsAttempts).toBe(2);
    expect(result.features).toEqual(featuresData);
    expect(result.settings).toEqual([]);
  });

  it('serves cached data without fetching or sleeping during the cooldown after a failure', async () => {
    fetchMock.mockRejectedValue(new Error('network error'));

    const { getConfig } = await loadConfigCache();

    const first = getConfig();
    await vi.runAllTimersAsync();
    await first;
    expect(fetchMock).toHaveBeenCalledTimes(3);

    vi.advanceTimersByTime(29_999);
    // Awaited without running timers, so it resolves without any backoff sleep.
    await getConfig();
    expect(fetchMock).toHaveBeenCalledTimes(3);

    vi.advanceTimersByTime(1);
    const afterCooldown = getConfig();
    await vi.runAllTimersAsync();
    await afterCooldown;
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('fetches on a forced refresh during the cooldown', async () => {
    fetchMock.mockRejectedValue(new Error('network error'));

    const { getConfig } = await loadConfigCache();
    const first = getConfig();
    await vi.runAllTimersAsync();
    await first;

    const featuresData = [{ name: 'FEATURE_A', value: 'true' }];
    fetchMock.mockResolvedValue(jsonResponse(featuresData));
    const forced = getConfig(true);
    await vi.runAllTimersAsync();
    const result = await forced;

    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(result.features).toEqual(featuresData);
  });

  it('gives a forced refresh rows from a request that started after it was called', async () => {
    let value = 'old';
    const pending: Array<() => void> = [];
    fetchMock.mockImplementation(() => {
      const rows = [{ name: 'X', value }];
      return new Promise((resolve) => pending.push(() => resolve(jsonResponse(rows))));
    });

    const { getConfig } = await loadConfigCache();

    const unforced = getConfig();
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    value = 'new';
    const forced = getConfig(true);
    pending.splice(0).forEach((release) => release());
    await unforced;
    await vi.advanceTimersByTimeAsync(0);
    expect(fetchMock).toHaveBeenCalledTimes(6);
    pending.splice(0).forEach((release) => release());

    const result = await forced;
    expect(result.features).toEqual([{ name: 'X', value: 'new' }]);
  });

  it('shares one fetch between concurrent unforced callers', async () => {
    fetchMock.mockResolvedValue(jsonResponse([]));

    const { getConfig } = await loadConfigCache();
    const both = Promise.all([getConfig(), getConfig()]);
    await vi.runAllTimersAsync();
    await both;

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('keeps cached data when a forced refresh fails', async () => {
    const featuresData = [{ name: 'FEATURE_A', value: 'true' }];
    fetchMock.mockResolvedValue(jsonResponse(featuresData));

    const { getConfig } = await loadConfigCache();
    const first = getConfig();
    await vi.runAllTimersAsync();
    await first;

    fetchMock.mockRejectedValue(new Error('network error'));
    const forced = getConfig(true);
    await vi.runAllTimersAsync();
    const result = await forced;

    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(result.features).toEqual(featuresData);
  });

  it('starts the cache TTL when a fetch completes, not when it starts', async () => {
    import.meta.env.VITE_MAX_CONFIG_RETRIES = '1';
    // No jitter, so every kind's single 5s backoff ends at the same moment.
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    let attempts = 0;
    fetchMock.mockImplementation(() => {
      attempts += 1;
      return attempts <= 3
        ? Promise.reject(new Error('network error'))
        : Promise.resolve(jsonResponse([]));
    });

    const { getConfig } = await loadConfigCache();
    const start = Date.now();
    const first = getConfig();
    await vi.runAllTimersAsync();
    await first;
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(Date.now() - start).toBe(5000);

    vi.advanceTimersByTime(4 * 60 * 60 * 1000 - 1);
    await getConfig();
    expect(fetchMock).toHaveBeenCalledTimes(6);

    vi.advanceTimersByTime(1);
    const expired = getConfig();
    await vi.runAllTimersAsync();
    await expired;
    expect(fetchMock).toHaveBeenCalledTimes(9);
  });
});
