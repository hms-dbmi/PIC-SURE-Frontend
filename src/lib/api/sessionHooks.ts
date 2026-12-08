/**
 * How the API client and the logger reach the signed-in session without importing it. The session
 * module registers these when it loads; until then every request goes as an anonymous visitor.
 */
export interface SessionHooks {
  /** The signed-in user's bearer token; empty or null when nobody is signed in. */
  getToken(): string | null;
  /**
   * A 401 rejected the token that is still current, or a keyless request while nobody is signed
   * in: end the session and send them back to log in.
   */
  onUnauthorized(): void;
  /**
   * PSAMA refused a request sent with `token` in a way that may mean the user has yet to accept the
   * terms of service. Returns false to end the session like any other 403.
   */
  onTermsRefusal(token: string): boolean;
  /**
   * A 403 that is neither a consent denial nor the terms, on a request sent with the token that is
   * still current or while nobody is signed in: end the session. `openAccess` when the
   * request was for open-access data, so nothing the user asked for was refused.
   */
  onForbidden(openAccess: boolean): void;
  /**
   * A successful response to a request sent with the token that is still current carried a
   * refreshed token in its Authorization header.
   */
  onTokenRefreshed(token: string): void;
  /**
   * Aborts when this session ends or another user's token replaces it (`Session.onEnd`), so work
   * it started stops instead of carrying on as whoever is signed in next.
   */
  endSignal(): AbortSignal;
}

const anonymous: SessionHooks = {
  getToken: () => null,
  onUnauthorized: () => {},
  onTermsRefusal: () => false,
  onForbidden: () => {},
  onTokenRefreshed: () => {},
  endSignal: () => new AbortController().signal,
};

let hooks = anonymous;

export function registerSessionHooks(next: SessionHooks): void {
  hooks = next;
}

export function sessionHooks(): SessionHooks {
  return hooks;
}
