import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('#lib/telemetry/logger.ts', () => ({
  createLog: vi.fn(),
  log: vi.fn(),
  getSessionId: () => 'session-id',
  registerSignedInUser: vi.fn(),
}));

import { sessionHooks } from '#lib/api/sessionHooks.ts';
import { ACCESS } from '#lib/auth/access.ts';
import { requireAccess } from '#lib/auth/guard.ts';
import { Session, session } from '#lib/auth/session.svelte.ts';
import { config } from '#lib/config/config.svelte.ts';
import { createLog, registerSignedInUser } from '#lib/telemetry/logger.ts';

const answer = (body: object) => () => Promise.resolve(new Response(JSON.stringify(body)));

/** Stubs fetch so the first request waits for `respond`, and later ones answer `{}`. */
function holdFirstRequest() {
  const held: { respond: (response: Response) => void } = { respond: () => {} };
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => (held.respond = resolve)))
      .mockImplementation(answer({})),
  );
  return held;
}

// The flags the terms dialog checks; with either off, the app never asks for the terms.
const askForTerms = (on: boolean) => {
  config.features.termsOfService = on;
  config.features.enforceTermsOfService = on;
};

afterEach(() => {
  session.clear();
  askForTerms(false);
  vi.unstubAllGlobals();
});

/** How many times an effect ran `work` while `change` was applied after its first run. */
function effectRuns(work: () => unknown, change: () => void): number {
  let runs = 0;
  const stop = $effect.root(() => {
    $effect(() => {
      runs++;
      work();
    });
  });
  flushSync();
  change();
  flushSync();
  stop();
  return runs;
}

describe('a session started in another tab', () => {
  it('signs this tab in and out', () => {
    localStorage.setItem('token', 'from-another-tab');
    window.dispatchEvent(new StorageEvent('storage', { key: 'token' }));

    expect(session.token).toBe('from-another-tab');

    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));

    expect(session.isLoggedIn).toBe(false);
  });
});

describe('work started inside an effect', () => {
  it('is not re-run when a request it sent reads a token that changes later', () => {
    expect(
      effectRuns(
        () => sessionHooks().getToken(),
        () => session.setToken('refreshed'),
      ),
    ).toBe(1);
  });

  it('is not re-run when the profile it loaded changes', () => {
    session.user = { privileges: ['QUERY'], token: 'long-term', consents: [] };

    expect(
      effectRuns(
        () => {
          void session.loadUser();
          void session.ensureConsentsLoaded();
        },
        () => (session.user = { ...session.user, email: 'changed@example.org' }),
      ),
    ).toBe(1);
  });

  it('is not re-run when it logs, loads consents or logs out and the session changes', async () => {
    vi.stubGlobal('fetch', vi.fn(answer({})));
    const signedInUser = vi.mocked(registerSignedInUser).mock.calls[0][0];
    session.setToken('token');

    expect(
      effectRuns(
        () => {
          signedInUser();
          void session.loadConsents();
          void session.logout();
        },
        () => {
          session.setToken('another-token');
          session.user = { email: 'changed@example.org' };
        },
      ),
    ).toBe(1);
    await session.logout();
  });
});

describe('a profile request', () => {
  it('is dropped, and consents are not asked for, when the session ends before it answers', async () => {
    session.setToken('token');
    const request = holdFirstRequest();

    const hydrating = session.hydrate();
    session.clear();
    request.respond(
      new Response(JSON.stringify({ email: 'gone@example.org', privileges: ['SUPER'] })),
    );
    await hydrating;

    expect(session.user).toEqual({});
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('is dropped when a logout ends the session before it answers', async () => {
    session.setToken('token');
    const request = holdFirstRequest();

    const hydrating = session.hydrate();
    await session.logout();
    request.respond(
      new Response(JSON.stringify({ email: 'gone@example.org', privileges: ['SUPER'] })),
    );
    await hydrating;

    expect(session.user).toEqual({});
  });

  it('leaves out a long-term token that arrives after the session ended', async () => {
    session.setToken('token');
    const request = holdFirstRequest();

    const refreshing = session.refreshLongTermToken();
    session.clear();
    request.respond(new Response(JSON.stringify({ userLongTermToken: 'long-term' })));
    await refreshing;

    expect(session.user).toEqual({});
  });
});

describe('a refreshed token', () => {
  it('does not sign the user back in when it arrives after the session ended', () => {
    session.setToken('token');
    session.clear();

    sessionHooks().onTokenRefreshed('late');

    expect(session.isLoggedIn).toBe(false);
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('is ignored while a logout waits for PSAMA', async () => {
    const psamaLogout = holdFirstRequest();
    const token = jwt('leaving');
    session.setToken(token);
    session.user = { privileges: ['QUERY'] };

    const loggingOut = session.logout();
    // Same subject: another user's token would end the session on its own, fix or not.
    sessionHooks().onTokenRefreshed(token + 'refreshed');
    const tokenDuringLogout = localStorage.getItem('token');
    psamaLogout.respond(new Response('{}'));
    await loggingOut;
    await new Promise((resolve) => setTimeout(resolve));

    expect(tokenDuringLogout).toBe(token);
    // Only PSAMA's logout: no profile or consents request for the refreshed token.
    expect(fetch).toHaveBeenCalledOnce();
    expect(localStorage.getItem('token')).toBeNull();
    expect(JSON.parse(sessionStorage.getItem('user') ?? '{}')).toEqual({});
    expect(sessionStorage.getItem('logout-reason')).toBeNull();
  });
});

/** An unsigned JWT for `sub` that expires in an hour. */
function jwt(sub: string): string {
  const encode = (part: object) => btoa(JSON.stringify(part)).replace(/=+$/, '');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  return `${encode({ alg: 'none' })}.${encode({ sub, exp })}.signature`;
}

/**
 * Stubs fetch the way PSAMA answers a user who has not accepted the terms: a 403 with an empty body.
 * Returns the paths it was asked for.
 */
function refuseUntilTermsAccepted() {
  const paths: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      paths.push(new URL(String(input), 'http://localhost').pathname);
      return Promise.resolve(new Response('', { status: 403 }));
    }),
  );
  return paths;
}

/** Stubs fetch with a profile and consents, and returns the paths it was asked for. */
function stubPsama(profile: object = { privileges: ['QUERY'] }) {
  const paths: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      paths.push(path);
      const body = path.endsWith('/consents') ? { consents: ['phs1'] } : profile;
      return Promise.resolve(new Response(JSON.stringify(body)));
    }),
  );
  return paths;
}

describe('the bootstrap', () => {
  it('loads the profile and consents once per token', async () => {
    const paths = stubPsama();
    session.setToken(jwt('fresh-tab'));

    await Promise.all([session.bootstrap(), session.bootstrap()]);
    await session.bootstrap();
    await session.consentsSettled();

    expect(paths.filter((path) => path.endsWith('/me'))).toHaveLength(1);
    expect(session.privileges).toEqual(['QUERY']);
    expect(session.consentedStudies).toEqual(['phs1']);
  });

  it('leaves a tab that already has the profile alone', async () => {
    const paths = stubPsama();
    session.setToken(jwt('restored'));
    session.user = { privileges: ['QUERY'] };

    await session.bootstrap();

    expect(paths).toEqual([]);
  });

  it('leaves a user who has not accepted the terms to the terms dialog', async () => {
    askForTerms(true);
    const paths = stubPsama();
    session.setToken(jwt('terms-pending'));
    session.user = { acceptedTOS: false };

    await session.bootstrap();

    expect(paths).toEqual([]);
    expect(session.profileFailed).toBe(false);
  });

  it('loads the profile of such a user where the app does not ask for the terms', async () => {
    const paths = stubPsama();
    session.setToken(jwt('terms-not-asked'));
    session.user = { acceptedTOS: false };

    await session.bootstrap();

    expect(paths).toContain('/psama/user/me');
    expect(session.privileges).toEqual(['QUERY']);
  });

  it('asks for the consents of such a user where the app does not ask for the terms', async () => {
    const paths = stubPsama();
    session.setToken(jwt('terms-not-asked-consents'));
    session.user = { privileges: ['QUERY'], acceptedTOS: false };

    await session.ensureConsentsLoaded();

    expect(paths).toEqual(['/psama/user/me/consents']);
  });

  it('records a failed profile request instead of rejecting', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('', { status: 500 }))),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    session.setToken(jwt('psama-down'));

    await expect(session.bootstrap()).resolves.toBeUndefined();

    expect(session.profileFailed).toBe(true);
    expect(vi.mocked(createLog)).toHaveBeenCalledWith('AUTH', 'auth.hydrate_failed', {
      error: expect.any(String),
    });
  });

  it('stops reporting a failure once a later request loads the profile', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(new Response('', { status: 500 }))),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});
    session.setToken(jwt('recovered'));
    await session.bootstrap();
    stubPsama();

    await session.loadUser(true, true);

    expect(session.profileFailed).toBe(false);
  });

  it('makes a consents check wait for it instead of asking twice', async () => {
    const paths = stubPsama();
    session.setToken(jwt('early-reader'));

    const booting = session.bootstrap();
    const consents = await session.ensureConsentsLoaded();
    await booting;

    expect(consents).toEqual(['phs1']);
    expect(paths.filter((path) => path.endsWith('/consents'))).toHaveLength(1);
  });

  it('makes a page waiting for the consents wait for the profile first', async () => {
    stubPsama();
    session.setToken(jwt('public-page'));

    const booting = session.bootstrap();
    await session.consentsSettled();

    expect(session.accessUnavailable).toBe(false);
    expect(session.consentedStudies).toEqual(['phs1']);
    await booting;
  });
});

describe('a refusal that may mean the user has not accepted the terms', () => {
  beforeEach(() => askForTerms(true));

  it('opens the terms dialog instead of failing the bootstrap', async () => {
    const paths = refuseUntilTermsAccepted();
    vi.mocked(createLog).mockClear();
    session.setToken(jwt('fresh-tab-terms-pending'));

    await session.bootstrap();

    expect(session.isLoggedIn).toBe(true);
    expect(session.user.acceptedTOS).toBe(false);
    expect(session.profileFailed).toBe(false);
    expect(vi.mocked(createLog)).not.toHaveBeenCalledWith(
      'AUTH',
      'auth.hydrate_failed',
      expect.anything(),
    );
    expect(paths).toEqual(['/psama/user/me']);
  });

  it('ends the session of a user who has accepted the terms', () => {
    const token = jwt('accepted');
    session.setToken(token);
    session.user = { privileges: ['QUERY'], acceptedTOS: true };

    expect(sessionHooks().onTermsRefusal(token)).toBe(false);
  });

  it('ends the session where the app does not ask for the terms', () => {
    askForTerms(false);
    const token = jwt('terms-off');
    session.setToken(token);

    expect(sessionHooks().onTermsRefusal(token)).toBe(false);
    expect(session.user.acceptedTOS).toBeUndefined();
  });

  it('changes nothing when it answered a token this tab has replaced', () => {
    session.setToken(jwt('signed-in-elsewhere'));
    session.user = { privileges: ['QUERY'], acceptedTOS: true };

    expect(sessionHooks().onTermsRefusal(jwt('replaced'))).toBe(true);
    expect(session.user.acceptedTOS).toBe(true);
  });

  it('means no consents are asked for until the user accepts', async () => {
    const paths = refuseUntilTermsAccepted();
    session.setToken(jwt('terms-pending-consents'));
    session.user = { acceptedTOS: false };

    await expect(session.ensureConsentsLoaded()).resolves.toBeUndefined();

    expect(paths).toEqual([]);
  });

  it('of the consents is neither retried nor reported as unavailable access', async () => {
    const paths = refuseUntilTermsAccepted();
    const showAccessUnavailable = vi.fn();
    session.connect({
      navigate: vi.fn(),
      rerunGuards: vi.fn(),
      currentUrl: () => new URL('http://localhost/'),
      showAccessUnavailable,
    });
    session.setToken(jwt('terms-pending-refused'));

    await session.loadConsents();

    expect(paths).toEqual(['/psama/user/me/consents']);
    expect(showAccessUnavailable).not.toHaveBeenCalled();
    expect(session.user.acceptedTOS).toBe(false);
  });
});

describe('another tab changing the token', () => {
  const storeFromAnotherTab = (token: string) => {
    if (token) localStorage.setItem('token', token);
    else localStorage.removeItem('token');
    window.dispatchEvent(new StorageEvent('storage', { key: 'token' }));
  };
  const rerunGuards = vi.fn(async () => {});

  beforeEach(() => {
    rerunGuards.mockClear();
    session.connect({
      navigate: vi.fn(),
      rerunGuards,
      currentUrl: () => new URL('http://localhost/explorer'),
      showAccessUnavailable: vi.fn(),
    });
  });

  it('runs this page’s guards again when the other tab signs out', () => {
    session.setToken(jwt('signing-out'));

    storeFromAnotherTab('');

    expect(rerunGuards).toHaveBeenCalledOnce();
  });

  it('runs this page’s guards again when the other tab clears the storage', () => {
    session.setToken(jwt('cleared'));

    localStorage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));

    expect(rerunGuards).toHaveBeenCalledOnce();
  });

  it('runs this page’s guards again for the new user when the other tab signs in as someone else', async () => {
    stubPsama({ privileges: ['NAMED_DATASET'] });
    session.setToken(jwt('admin'));
    session.user = { privileges: ['SUPER_ADMIN'], consents: [] };
    let guardedToken = '';
    rerunGuards.mockImplementationOnce(async () => {
      guardedToken = session.token;
    });

    storeFromAnotherTab(jwt('analyst'));

    expect(rerunGuards).toHaveBeenCalledOnce();
    expect(guardedToken).toBe(jwt('analyst'));
  });

  it('forgets this tab’s profile when the other tab signs out', () => {
    session.setToken(jwt('signing-out'));
    session.user = { privileges: ['SUPER_ADMIN'] };

    storeFromAnotherTab('');

    expect(session.user).toEqual({});
    expect(sessionStorage.getItem('user')).toBe('{}');
  });

  it('loads the new user’s profile when the other tab signs in as someone else', async () => {
    const paths = stubPsama({ privileges: ['NAMED_DATASET'] });
    session.setToken(jwt('user-a'));
    session.user = { privileges: ['SUPER_ADMIN'], consents: [] };

    storeFromAnotherTab(jwt('user-b'));
    expect(session.user.privileges).toBeUndefined();
    await session.bootstrap();

    expect(paths.filter((path) => path.endsWith('/me'))).toHaveLength(1);
    expect(session.privileges).toEqual(['NAMED_DATASET']);
  });

  it('keeps the profile when the other tab refreshes the same user’s token', () => {
    const paths = stubPsama();
    session.setToken(jwt('refreshing'));
    session.user = { privileges: ['QUERY'], consents: [] };

    storeFromAnotherTab(jwt('refreshing') + 'x');

    expect(session.privileges).toEqual(['QUERY']);
    expect(paths).toEqual([]);
    expect(rerunGuards).not.toHaveBeenCalled();
  });
});

describe('guards that check privileges', () => {
  it('share the bootstrap, so running them again sends no request', async () => {
    const paths = stubPsama({ privileges: ['PIC_SURE_ANY_QUERY', 'NAMED_DATASET'] });
    session.setToken(jwt('guarded'));
    const event = { url: new URL('http://localhost/dataset'), parent: async () => ({}) };

    // A navigation, then a preload and an invalidate running the guard again.
    for (let run = 0; run < 3; run++) await requireAccess(event, ACCESS.dataset);
    await session.consentsSettled();

    expect(paths.filter((path) => path.endsWith('/me'))).toHaveLength(1);
  });
});

describe('the end of a session', () => {
  it('tells its listeners on logout and on clear, until they unsubscribe', async () => {
    vi.stubGlobal('fetch', vi.fn(answer({})));
    const ended = vi.fn();
    const unsubscribe = session.onEnd(ended);

    session.setToken('token');
    await session.logout();
    session.clear();
    unsubscribe();
    session.clear();

    expect(ended).toHaveBeenCalledTimes(2);
  });

  it('tells its listeners when another user signs in over it, but not on a refresh', () => {
    const ended = vi.fn();
    const unsubscribe = session.onEnd(ended);

    session.setToken(jwt('first'));
    session.setToken(jwt('first'));
    expect(ended).not.toHaveBeenCalled();

    session.setToken(jwt('second'));
    unsubscribe();
    expect(ended).toHaveBeenCalledOnce();
  });
});

describe('the profile', () => {
  it('is not restored in a tab that starts without a token', () => {
    sessionStorage.setItem('user', JSON.stringify({ privileges: ['QUERY'] }));
    // Remove the storage listeners the new session adds, so it can't react to later tests.
    const addListener = vi.spyOn(window, 'addEventListener');

    const fresh = new Session();

    for (const [type, listener] of addListener.mock.calls) {
      window.removeEventListener(type, listener);
    }
    addListener.mockRestore();
    expect(fresh.user).toEqual({});
  });

  it('is kept in this tab’s sessionStorage without its long-term token', () => {
    session.user = { email: 'set@example.org', token: 'long-term', privileges: ['QUERY'] };

    expect(session.user.token).toBe('long-term');
    expect(JSON.parse(sessionStorage.getItem('user') ?? '')).toEqual({
      email: 'set@example.org',
      privileges: ['QUERY'],
    });
  });

  it('is restored from sessionStorage when its consents are a list', async () => {
    localStorage.setItem('token', jwt('restored'));
    sessionStorage.setItem('user', JSON.stringify({ privileges: ['QUERY'], consents: ['phs1'] }));
    vi.resetModules();
    const { session: restored } = await import('#lib/auth/session.svelte.ts');

    expect(restored.consentedStudies).toEqual(['phs1']);
    restored.clear();
  });

  it('is dropped, and loaded again, when it was saved with consents as a map', async () => {
    localStorage.setItem('token', jwt('restored'));
    sessionStorage.setItem(
      'user',
      JSON.stringify({ privileges: ['QUERY'], consents: { '\\_consents\\': ['phs0'] } }),
    );
    vi.resetModules();
    const { session: restored } = await import('#lib/auth/session.svelte.ts');
    expect(restored.user).toEqual({});

    const paths = stubPsama();
    await restored.bootstrap();
    await restored.consentsSettled();

    expect(paths.some((path) => path.endsWith('/me'))).toBe(true);
    expect(restored.consentedStudies).toEqual(['phs1']);
    restored.clear();
  });
});
