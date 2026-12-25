# Mock API server

A standalone HTTP server for local dev. It exists because
`vite dev` alone has no backend to talk to - every page that fetches data errors out.
Playwright tests don't use this; they mock each route themselves (see `custom-context.ts`).

## Running it

```sh
npm run mock-api    # starts the mock server on :9000
npm run dev          # separate terminal - vite's dev proxy forwards /picsure and /psama to it
```

The proxy is wired up in `vite.config.ts` and only active outside Playwright's `test` mode,
so it never affects the e2e suite.

**`VITE_ORIGIN` must point at your `vite dev` server** (e.g. `http://localhost:5173`) or
straight at the mock server (`http://localhost:9000`), not a production-style domain. `src/lib/config/server/cache.ts` makes a real server-side `fetch`
to `${VITE_ORIGIN}/picsure/...` on every page load - if that doesn't resolve to the running
dev server, requests never reach the proxy (or the mock) at all, and you'll see
`ECONNREFUSED` in the terminal instead of a 404 in the browser.

## Coverage

Every path in `src/lib/api/paths.ts` has a mock; `tests/support/mock-server.test.ts` fails when
one is added without a mock here.

| File            | Routes                                                               |
| --------------- | -------------------------------------------------------------------- |
| `dictionary.ts` | concept search, facets, details, hierarchy, trees, dashboard, genes  |
| `query.ts`      | counts, plots, variant excerpts, exports, saved datasets             |
| `banners.ts`    | the public banner feed and banner management                         |
| `apiKeys.ts`    | platform, user and public API keys, open-access sessions             |
| `openapi.ts`    | the API page's service documents                                     |
| `index.ts`      | configuration, login, PSAMA admin (roles, users, ...), audit logging |

The data lives in `tests/support/data`, which the unit and browser tests read too: a change there
shows up in both, and tests take names and counts from it instead of repeating them. Data only one
test needs stays in that test.

The studies and variables are in `catalog.ts`. Search, facets, trees, the dashboard, counts and
plots are all derived from it (`cohort.ts` does the numbers), so edit that one list to review a
page with other data. The mock user has no access to ARIC, so it appears in Discover but not in
Explore. Counts are worked out per study, so filters on two studies joined with AND match nobody.
Changes made in the app last until the mock server restarts.

Audit-log forwarding (`src/routes/api/v1/log`) targets a gateway sidecar at
`http://localhost/picsure/logging/audit` by default, which nothing provides locally -
set `LOGGING_TARGET=http://localhost:9000/picsure/logging/audit` in `.env` to send those
events here instead of ECONNREFUSED-ing on every logged action. The route also checks the
caller's token with PSAMA at `http://localhost/psama/token/identity`; set
`IDENTITY_TARGET=http://localhost:9000/psama/token/identity` to have this server answer (it
accepts every token). Without it, logged-in events are forwarded marked `unverified`.

This favors "good enough to click through the app" over exactly replicating backend
business logic. Counts are made up: they react to filters, but they aren't real results.

## Logging in without a real IDP

Auth0/Okta/Fence/RAS all redirect to a real external identity provider, which no local mock
can stand in for - there's no hosted login page to fake. Two ways around that:

**Option 1: the MOCK auth provider.** `src/lib/auth/providers/MOCK.ts` skips the external redirect
entirely and jumps straight to the same `/login/loading` callback a real provider would
eventually land on, with a fabricated token - the rest of the login pipeline
(`authenticate` -> `psama/authentication/:provider` -> `picsureUser`) runs unmodified
against this mock server. Enable it by pointing a provider's `_TYPE` at `MOCK` in `.env`:

```sh
VITE_AUTH_PROVIDER_MODULE_MOCK=true
VITE_AUTH_PROVIDER_MODULE_MOCK_TYPE=MOCK
VITE_AUTH_PROVIDER_MODULE_MOCK_DESCRIPTION=Mock Login (local dev)
```

(or repoint an existing provider's `_TYPE` from `AUTH0` to `MOCK` to reuse its button/label).

By default this logs you in as the fully-privileged `picsureUser` fixture. To exercise a
different privilege level, add `_PERSONA` alongside the block above:

```sh
VITE_AUTH_PROVIDER_MODULE_MOCK_PERSONA=admin   # admin | super | general | noScope | noTOS
```

`MOCK.ts` sends this to `psama/authentication/mock` when you click the button, and the mock
server remembers it for the `psama/user/me` request that immediately follows. It forgets when it
restarts: log in again, or also start it with the same persona in `MOCK_USER_PERSONA` (below).

**Option 2: skip the login UI.** From the browser console:

```js
localStorage.setItem('token', '<mockToken from tests/support/data/users.ts>');
```

then reload - `psama/user/me` answers as `picsureUser` regardless of how the token got there.
This path never calls `authenticate`, so pick a persona with `MOCK_USER_PERSONA` before
starting the mock server instead of `_PERSONA` in `.env`:

```sh
MOCK_USER_PERSONA=admin npm run mock-api   # admin | super | general | noScope | noTOS
```
