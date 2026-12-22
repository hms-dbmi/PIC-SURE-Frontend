# Mock API server

A standalone HTTP server for local dev, backed by the same fixtures Playwright's
per-test route mocking already uses (`tests/support/mock-data.ts`). It exists because
`vite dev` alone has no backend to talk to - every page that fetches data errors out.
Playwright tests don't use this; they mock each route themselves (see `custom-context.ts`).

## Running it

```sh
npm run mock-api    # starts the mock server on :9000
npm run dev          # separate terminal - vite's dev proxy forwards /picsure and /psama to it
```

The proxy is wired up in `vite.config.ts` and only active outside Playwright's `test` mode,
so it never affects the e2e suite.

**`VITE_ORIGIN` must point at your `vite dev` server** (e.g. `http://localhost:5173`), not
a production-style domain. `src/lib/config/server/cache.ts` makes a real server-side `fetch`
to `${VITE_ORIGIN}/picsure/...` on every page load - if that doesn't resolve to the running
dev server, requests never reach the proxy (or the mock) at all, and you'll see
`ECONNREFUSED` in the terminal instead of a 404 in the browser.

## Coverage

Search, facets, dictionary concepts/tree/hierarchy, dashboard, saved datasets, query
execution (cross counts, patient counts, variant export, dataframe export/status/signed-url),
runtime + admin configuration, audit logging, and the full PSAMA admin surface (roles,
privileges, connections, users, applications, TOS). Also the assisted-search chat
(`POST /picsure/ai/chat`, canned keyword replies; set `VITE_ENABLE_ASSISTED_SEARCH=true` and log in as the `assistant` persona, which holds the assisted-search privilege).
Also the analysis workbench (chat, views, download, session close, attaching a paper; set `VITE_ENABLE_ANALYSIS_WORKBENCH=true` too). A message containing `analyse`, `plot`, `table` or `cell` returns sample cells and a cohort load. Add `slow` (`slow analysis`) to hold the reply for 6 seconds and see the turn's progress meanwhile: an update, and a cell that runs and then finishes. Any PDF attaches as a paper of 25 pages, except one containing the text `locked`, which is refused; messages sent with a paper are slow in the same way, and the reply keeps the update.
See `index.ts` for the full route table.

Audit-log forwarding (`src/routes/api/v1/log`) targets a gateway sidecar at
`http://localhost/picsure/logging/audit` by default, which nothing provides locally -
set `LOGGING_TARGET=http://localhost:9000/picsure/logging/audit` in `.env` to send those
events here instead of ECONNREFUSED-ing on every logged action. The route also checks the
caller's token with PSAMA at `http://localhost/psama/token/identity`; set
`IDENTITY_TARGET=http://localhost:9000/psama/token/identity` to have this server answer (it
accepts every token). Without it, logged-in events are forwarded marked `unverified`.

This favors "good enough to click through the app" over exactly replicating backend
business logic - search relevance, filter math, and real query execution aren't reproduced.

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
server remembers it for the `psama/user/me` request that immediately follows.

**Option 2: skip the login UI.** From the browser console:

```js
localStorage.setItem('token', '<mockToken from mock-data.ts>');
```

then reload - `psama/user/me` answers as `picsureUser` regardless of how the token got there.
This path never calls `authenticate`, so pick a persona with `MOCK_USER_PERSONA` before
starting the mock server instead of `_PERSONA` in `.env`:

```sh
MOCK_USER_PERSONA=admin npm run mock-api   # admin | super | general | noScope | noTOS
```
