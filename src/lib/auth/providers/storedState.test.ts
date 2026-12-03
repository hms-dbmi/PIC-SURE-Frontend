// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('#lib/auth/nav.ts', () => ({ routes: [] }));

import AuthProvider, { findLoginProvider } from '#lib/auth/providers/AuthProvider.ts';
import { createLog, registerSignedInUser } from '#lib/telemetry/logger.ts';

class TestProvider extends AuthProvider {
  login = async (redirect: string, type: string, idp?: string) =>
    this.saveState(redirect, type, idp);
  readState = () => this.getState();
}

const first = { name: 'ERA', type: 'OKTA', description: 'ERA', enabled: true };
const second = { name: 'GOOGLE', type: 'AUTH0', description: 'Google', enabled: true };

afterEach(() => {
  sessionStorage.clear();
  registerSignedInUser(() => undefined);
});

describe('stored login state', () => {
  it.each(['AUTH0', ''])(
    'replaces a previous login when the next type is %j and has no idp',
    async (type) => {
      await new TestProvider(first).login('/old', first.type, 'era');
      await new TestProvider(second).login('/dataset?tab=mine', type);
      registerSignedInUser(() => ({ userId: 'user', email: 'user@example.org', privileges: [] }));

      expect(new TestProvider(second).readState()).toEqual({
        redirect: '/dataset?tab=mine',
        type: type || 'FENCE',
        idp: '',
      });
      expect(findLoginProvider([first, second])).toBe(second);
      expect(createLog('AUTH', 'login.success')).toMatchObject({
        user_id_provider: type || undefined,
        idp: undefined,
      });
    },
  );

  it('round-trips all callback fields across provider instances', async () => {
    await new TestProvider(first).login('/explorer?search=age', 'OKTA', 'era');
    expect(new TestProvider(first).readState()).toEqual({
      redirect: '/explorer?search=age',
      type: 'OKTA',
      idp: 'era',
    });
    expect(findLoginProvider([first, second])).toBe(first);
  });

  it('keeps the browser defaults when no state exists', () => {
    expect(new TestProvider(first).readState()).toEqual({ redirect: '/', type: 'FENCE', idp: '' });
    expect(findLoginProvider([first, second])).toBeUndefined();
  });
});
