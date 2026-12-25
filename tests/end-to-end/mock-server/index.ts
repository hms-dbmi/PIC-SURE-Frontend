/**
 * Standalone mock API for local dev (`npm run dev`). Playwright tests mock each route
 * themselves per-test (see custom-context.ts) and don't need this - it exists because
 * `vite dev` alone has no backend to talk to, so every page that fetches data errors out.
 *
 * Run with `npm run mock-api`, then enable the matching proxy in vite.config.ts (already
 * wired up) so `/picsure` and `/psama` requests reach this server instead of failing.
 *
 * Studies and variables come from catalog.ts, which search, counts and plots are derived from;
 * users and access records come from tests/support/mock-data.ts, shared with e2e. Coverage favors
 * "good enough to click through the app" over replicating backend business logic.
 */
import { createServer } from 'node:http';
import { Picsure, Psama } from '../../../src/lib/api/paths';
import { mockToken, picsureUser, userTypes } from '../../support/mock-data';
import { userConsents } from './catalog';
import { on, json, text, noContent, dispatch } from './router';
import { state, nextId } from './state';
// Each registers its own routes.
import './dictionary';
import './query';
import './banners';
import './apiKeys';
import './openapi';

const PORT = Number(process.env.MOCK_API_PORT ?? 9000);

const path = (p: string) => `/${p}`;

/* ---------------------------------------------------------------------------------------
 * Configuration (both the runtime config the app reads and the admin CRUD screens)
 * ------------------------------------------------------------------------------------- */

// Empty until an admin row is added below - the app falls back to its baked-in defaults
// and whatever VITE_* env vars are set (see .env.example) until then. Matches how
// Playwright's context-level default mock treats this endpoint (see custom-context.ts).
on('GET', path(Picsure.Configuration.Get), ({ query, res }) => {
  const kind = query.get('kind');
  json(res, kind ? state.configRows.filter((r) => r.kind === kind) : []);
});

on('POST', path(Picsure.Configuration.Admin), ({ body, res }) => {
  const row = body as { name: string; kind: string; value: string; description?: string };
  const created = { ...row, uuid: nextId() };
  state.configRows.push(created);
  json(res, created);
});

on('PATCH', path(`${Picsure.Configuration.Admin}/:uuid`), ({ params, body, res }) => {
  const index = state.configRows.findIndex((r) => r.uuid === params.uuid);
  if (index === -1) {
    json(res, { error: 'config row not found' }, 404);
    return;
  }
  state.configRows[index] = { ...state.configRows[index], ...(body as object) };
  json(res, state.configRows[index]);
});

on('DELETE', path(`${Picsure.Configuration.Admin}/:uuid`), ({ params, res }) => {
  state.configRows = state.configRows.filter((r) => r.uuid !== params.uuid);
  noContent(res);
});

/* ---------------------------------------------------------------------------------------
 * Auth / user session
 *
 * Real OAuth redirects (Auth0/Okta/Fence/RAS) go to a real external IDP and can't be
 * satisfied by a local mock - use the MOCK provider (src/lib/auth/providers/MOCK.ts) instead, or
 * skip the login UI entirely and seed a session from the browser console:
 *   localStorage.setItem('token', '<mockToken from mock-data.ts>')
 * then reload - psama/user/me below will answer as picsureUser either way.
 *
 * To log in as something other than the default fully-privileged picsureUser - useful for
 * exercising admin-only pages or the "no consents" states locally - pick a persona
 * (admin|super|general|noScope|noTOS) one of two ways:
 *   - via the MOCK provider: set VITE_AUTH_PROVIDER_MODULE_<name>_PERSONA in .env
 *   - via the localStorage-token shortcut: set MOCK_USER_PERSONA before `npm run mock-api`
 * ------------------------------------------------------------------------------------- */

const scoped = { consents: userConsents, queryScopes: ['Gene_with_variant', ...userConsents] };
const defaultUser = { ...picsureUser, ...scoped };
const personas: Record<string, unknown> = {
  admin: { ...defaultUser, ...userTypes.adminUser },
  super: { ...defaultUser, ...userTypes.superUser },
  general: { ...defaultUser, ...userTypes.generalUser },
  noScope: { ...defaultUser, ...userTypes.noScopeUser },
  noTOS: { ...defaultUser, ...userTypes.noTOS },
};

function userForPersona(persona: string | undefined | null): unknown {
  const user = (persona && personas[persona]) || defaultUser;
  return state.acceptedTOS ? { ...(user as object), acceptedTOS: true } : user;
}

on('GET', path(Psama.User.Me), ({ query, res }) => {
  json(res, userForPersona(query.get('persona') ?? state.persona));
});

on('GET', path(Psama.User.Refresh), ({ res }) => {
  json(res, { userLongTermToken: mockToken });
});

on('GET', path(Psama.User.Consents), ({ res }) => {
  json(res, { consents: state.persona === 'noScope' ? [] : userConsents });
});

on('GET', path(Psama.User.Logout), ({ res }) => {
  noContent(res);
});

on('POST', path(`${Psama.Auth}/:provider`), ({ body, res }) => {
  const persona = (body as { persona?: string } | undefined)?.persona;
  if (persona) {
    state.persona = persona;
    state.acceptedTOS = false;
  }
  res.setHeader('Authorization', `Bearer ${mockToken}`);
  json(res, userForPersona(persona ?? state.persona));
});

on('GET', path(`${Psama.TOS}/latest`), ({ res }) => {
  text(res, '<p>Mock Terms of Service</p>', 200, 'text/html');
});

on('POST', path(`${Psama.TOS}/accept`), ({ res }) => {
  state.acceptedTOS = true;
  noContent(res);
});

on('POST', path(`${Psama.TOS}/update`), ({ body, res }) => {
  text(res, typeof body === 'string' ? body : '', 200, 'text/html');
});

/* ---------------------------------------------------------------------------------------
 * Admin: roles, privileges, connections, users, applications
 * ------------------------------------------------------------------------------------- */

on('GET', path(Psama.Role), ({ res }) => json(res, state.roles));
on('GET', path(`${Psama.Role}/:uuid`), ({ params, res }) => {
  json(res, state.roles.find((r) => r.uuid === params.uuid) ?? state.roles[0]);
});
on('POST', path(Psama.Role), ({ body, res }) => {
  const [role] = body as { name: string; description: string; privileges: { uuid: string }[] }[];
  const created = { ...role, uuid: nextId() };
  state.roles.push(created);
  json(res, { content: [created] });
});
on('PATCH', path(Psama.Role), ({ body, res }) => {
  const [role] = body as { uuid: string; privileges?: (string | { uuid: string })[] }[];
  const index = state.roles.findIndex((r) => r.uuid === role.uuid);
  // Like the real API, accepts privilege refs and responds with privilege objects.
  const privileges = role.privileges?.map((p) => (typeof p === 'string' ? { uuid: p } : p));
  const updated = {
    ...(index > -1 ? state.roles[index] : {}),
    ...role,
    ...(privileges && { privileges }),
  };
  if (index > -1) state.roles[index] = updated;
  else state.roles.push(updated);
  json(res, { content: [updated] });
});
on('DELETE', path(`${Psama.Role}/:uuid`), ({ params, res }) => {
  state.roles = state.roles.filter((r) => r.uuid !== params.uuid);
  noContent(res);
});

on('GET', path(Psama.Privilege), ({ res }) => json(res, state.privileges));
on('GET', path(`${Psama.Privilege}/:uuid`), ({ params, res }) => {
  json(res, state.privileges.find((p) => p.uuid === params.uuid) ?? state.privileges[0]);
});
on('POST', path(Psama.Privilege), ({ body, res }) => {
  const [privilege] = body as { name: string; description: string; application?: unknown }[];
  const created = { ...privilege, uuid: nextId() };
  state.privileges.push(created);
  json(res, [created]);
});
on('PATCH', path(Psama.Privilege), ({ body, res }) => {
  const [privilege] = body as { uuid: string }[];
  const index = state.privileges.findIndex((p) => p.uuid === privilege.uuid);
  const updated = { ...(index > -1 ? state.privileges[index] : {}), ...privilege };
  if (index > -1) state.privileges[index] = updated;
  else state.privileges.push(updated);
  noContent(res);
});
on('DELETE', path(`${Psama.Privilege}/:uuid`), ({ params, res }) => {
  state.privileges = state.privileges.filter((p) => p.uuid !== params.uuid);
  noContent(res);
});

on('GET', path(Psama.Connection), ({ res }) => json(res, state.connections));
on('POST', path(Psama.Connection), ({ body, res }) => {
  const [connection] = body as { id: string; label: string }[];
  const created = { ...connection, uuid: nextId() };
  state.connections.push(created);
  json(res, { content: [created] });
});
on('PATCH', path(Psama.Connection), ({ body, res }) => {
  const [connection] = body as { uuid: string }[];
  const index = state.connections.findIndex((c) => c.uuid === connection.uuid);
  const updated = { ...(index > -1 ? state.connections[index] : {}), ...connection };
  if (index > -1) state.connections[index] = updated;
  else state.connections.push(updated);
  json(res, [updated]);
});
on('DELETE', path(`${Psama.Connection}/:id`), ({ params, res }) => {
  state.connections = state.connections.filter((c) => c.id !== params.id);
  noContent(res);
});

on('GET', path(Psama.Users), ({ res }) => json(res, state.users));
on('GET', path(`${Psama.Users}/:uuid`), ({ params, res }) => {
  json(res, state.users.find((u) => u.uuid === params.uuid) ?? state.users[0]);
});
on('POST', path(Psama.Users), ({ body, res }) => {
  const [user] = body as { email: string }[];
  const created = { ...user, uuid: nextId() };
  state.users.push(created);
  json(res, [created]);
});
on('PATCH', path(Psama.Users), ({ body, res }) => {
  const [user] = body as { uuid: string }[];
  const index = state.users.findIndex((u) => u.uuid === user.uuid);
  const updated = { ...(index > -1 ? state.users[index] : {}), ...user };
  if (index > -1) state.users[index] = updated;
  else state.users.push(updated);
  json(res, [updated]);
});

on('GET', path(Psama.Application), ({ res }) => json(res, state.applications));

/* ---------------------------------------------------------------------------------------
 * Logging - src/routes/api/v1/log forwards here when LOGGING_TARGET points at this server, and
 * checks tokens here when IDENTITY_TARGET does (see .env.example); just swallow the event,
 * nothing reads it back locally.
 * ------------------------------------------------------------------------------------- */

on('POST', path('picsure/logging/audit'), ({ res }) => {
  noContent(res, 202);
});

// The log route checks the caller's token here when IDENTITY_TARGET points at this server. Every
// token with a sub counts as correctly signed.
on('POST', path('psama/token/identity'), ({ body, res }) => {
  const token =
    typeof body === 'object' && body !== null && 'token' in body && typeof body.token === 'string'
      ? body.token
      : '';
  let claims: unknown;
  try {
    claims = JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString());
  } catch {
    claims = undefined;
  }
  const sub =
    typeof claims === 'object' &&
    claims !== null &&
    'sub' in claims &&
    typeof claims.sub === 'string'
      ? claims.sub
      : null;
  json(res, { verified: sub !== null, sub });
});

// Only when run directly: mock-server.test.ts imports the routes without opening the port.
if (process.argv[1] === import.meta.filename) {
  const server = createServer((req, res) => {
    void dispatch(req, res);
  });

  server.listen(PORT, () => {
    console.log(`[mock-api] listening on http://localhost:${PORT}`);
    console.log('[mock-api] enable the proxy block in vite.config.ts, then run `npm run dev`');
  });
}
