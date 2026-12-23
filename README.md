# PIC-SURE Frontend

[![Tests](https://github.com/hms-dbmi/PIC-SURE-Frontend/actions/workflows/tests.yml/badge.svg)](https://github.com/hms-dbmi/PIC-SURE-Frontend/actions/workflows/tests.yml)
[![Docker Build](https://github.com/hms-dbmi/PIC-SURE-Frontend/actions/workflows/check-docker.yml/badge.svg)](https://github.com/hms-dbmi/PIC-SURE-Frontend/actions/workflows/check-docker.yml)
[![GitHub license](https://img.shields.io/github/license/hms-dbmi/pic-sure-hpds-ui)](https://github.com/hms-dbmi/PIC-SURE-Frontend/blob/main/LICENSE)

The user-facing web application for PIC-SURE — lets researchers search, filter, and export patient cohorts from clinical and genomic datasets. Built with [SvelteKit](https://kit.svelte.dev/), [Skeleton v3](https://v3.skeleton.dev/), and [Tailwind CSS](https://tailwindcss.com/).

To deploy the full PIC-SURE platform, see [pic-sure-all-in-one](https://github.com/hms-dbmi/pic-sure-all-in-one).

## Table of Contents

- [Requirements](#requirements)
- [Getting Started](#getting-started)
- [Configuration](#configuration)
- [Project Structure](#project-structure)
- [Development](#development)
- [Contributing](#contributing)
- [Support](#support)

## Requirements

- [Node.js](https://nodejs.org/) (see `.nvmrc` for the expected version)
- [pnpm](https://pnpm.io/)

## Getting Started

```bash
git clone https://github.com/hms-dbmi/PIC-SURE-Frontend
cd PIC-SURE-Frontend
pnpm install
cp .env.example .env
```

Edit `.env` before starting the dev server. At minimum you need:

- **Auth provider settings** (`VITE_AUTH_PROVIDER_MODULE_*`) — configures how users log in (e.g. Auth0 + Google OAuth2)
- **Auth0 tenant** (`VITE_AUTH0_TENANT`)

```bash
pnpm run dev
```

The dev server starts at `http://localhost:5173`. You'll need a running PIC-SURE backend to log in and query data.

## Configuration

Configuration is done through environment variables in `.env`. See [`.env.example`](.env.example) for all available options with inline comments.

Settings are grouped into a few categories:

| Category         | Variables                                                    | What it controls                      |
| ---------------- | ------------------------------------------------------------ | ------------------------------------- |
| Auth providers   | `VITE_AUTH_PROVIDER_MODULE_*`                                | Login methods shown on the login page |
| Pages & features | `VITE_OPEN`, `VITE_DASHBOARD`, `VITE_VARIANT_EXPLORER`, etc. | Which pages and features are enabled  |
| Theming          | `VITE_LOGO`, `VITE_DOTS_COLORS_CLASS`                        | Logo and login page appearance        |
| Export           | `VITE_ALLOW_EXPORT`, `VITE_ALLOW_DOWNLOAD`, etc.             | Data export behavior                  |
| Analytics        | `VITE_GOOGLE_ANALYTICS_ID`, `VITE_GOOGLE_TAG_MANAGER_ID`     | Tracking (leave blank to disable)     |

For full configuration documentation, see the [PIC-SURE Frontend Configuration Guide](https://pic-sure.gitbook.io/pic-sure-developer-guide/configuring-pic-sure/pic-sure-frontend-configuration).

Some PIC-SURE text is configurable. We provide a configuration file that is used for custom text elements [here](https://github.com/hms-dbmi/PIC-SURE-Frontend/blob/dev/src/lib/assets/configuration.json).

Feature flags, settings, and branding are also fetched from the PICSURE API (`GET:/picsure/configuration`) and cached server-side on startup (`src/hooks.server.ts`'s `init`, `src/lib/config/server/cache.ts`). Each request's SSR render and the client's hydration both resolve config from that same server-side cache: `src/routes/+layout.server.ts` reads it and passes it to `src/routes/+layout.ts`, which applies it to `configuration.svelte.ts`'s reactive `config` object via `applyConfig()` before anything renders. This mirrors the "bootstrap" pattern feature-flag services like LaunchDarkly and GrowthBook use to avoid a flash of default values on first load: the server evaluates once, and the client hydrates from that exact same payload instead of re-fetching. The cache is also available directly at `GET:/api/config`, and can be forced to refresh via `GET:/api/config/refresh`.

### Config sources & precedence

Features and settings are each resolved from up to three layers: hardcoded defaults, individual `VITE_<KEY>` env vars (see [`.env.example`](.env.example)), and rows fetched from the API.

- `VITE_API_CONFIG_FEATURES` / `VITE_API_CONFIG_SETTINGS` / `VITE_API_CONFIG_BRANDING` set the `kind` used to fetch each category from `GET:/picsure/configuration` (defaults: `ui:featureFlag`, `ui:setting`, `ui:branding`). Leave one blank to skip fetching that category from the API entirely, relying on env vars and defaults only.
- `VITE_CONFIG_MODE` decides who wins when both an env var and an API row are set for the same field:
  - `seed` (default): defaults -> env (if set) -> API (if set) wins
  - `override`: defaults -> API (if set) -> env (if set) wins
- "Set" means a non-blank value for boolean/number/JSON-typed fields (a blank value falls back to the default, since blank isn't a valid number or JSON and isn't distinguishable from "off") - see [`.env.example`](.env.example)'s Config precedence section. String-typed fields are the exception: an explicit blank is honored as a deliberate override, not "unset".

**Branding is the exception to this layering.** It defaults to whatever is in [`configuration.json`](https://github.com/hms-dbmi/PIC-SURE-Frontend/blob/dev/src/lib/assets/configuration.json), and only a narrow set of fields — currently just the logo (`VITE_LOGO`/`LOGO` and `VITE_LOGO_ALT`/`LOGO_ALT`) — can be seeded/overridden via env var or the API. Everything else under branding (sitemap, footer, landing page copy, etc.) is sourced from `configuration.json` and isn't wired up to env/API resolution at this time.

The API page publishes the per-key request limits, on the page and on the public access key card, when the `RATE_LIMIT_PER_MINUTE` and `RATE_LIMIT_PER_DAY` settings are both above 0 (set with `VITE_RATE_LIMIT_PER_MINUTE`/`VITE_RATE_LIMIT_PER_DAY` or a `ui:setting` row). Set them only on a deployment whose gateway enforces open-access rate limiting (`RATE_LIMIT_ENABLED=true`), using its per-key numbers (`RATE_LIMIT_USER_BURST_PER_MINUTE` and `RATE_LIMIT_USER_SUSTAINED_PER_DAY`). They default to 0 because the limiter is off by default.

This system is under active development and subject to change.

### AI-assisted search

The assistant (the chat toggle on Explorer and Discover) shows only when both of these hold, decided by `assistedSearchEnabled()` in `src/lib/assistedSearch/enabled.ts`:

- **The deployment offers it on that page:** the `ENABLE_ASSISTED_SEARCH` feature flag for Explorer, `ENABLE_ASSISTED_SEARCH_DISCOVER` for Discover. Some environments grant the privilege automatically to users but do not want the feature on so this enables or disables that feature in the UI. (The API has its own gating mechanism.)
- **The signed-in user holds the `ASSISTED_SEARCH` privilege** (`PicsurePrivileges.ASSISTED_SEARCH`), granted through roles like any other privilege. Currently, a logged-out visitor (open-access) never sees the assistant.

Moving between Explore and Discover starts a new conversation, so one page's counts are not repeated on the other, and the analysis workbench is offered on Explorer only.

Each page gets one kind of count: the UI sends `openAccess: true` from Discover, so the assistant counts with open access there, and `false` from Explorer, where a signed-in researcher gets exact counts only.

The API enforces the same privilege: `POST /picsure/ai/chat` and `GET /picsure/ai/chat/{requestId}` answer 403 without it, so hiding the toggle is a convenience, not the access check. The backend switch `AI_ENABLED` is separate; when it is off the endpoints answer 404 (see the [ai-service README](https://github.com/hms-dbmi/pic-sure/blob/main/services/pic-sure-ai-service/README.md#who-may-use-the-assistant)). To try it locally with the e2e mock server, set `VITE_ENABLE_ASSISTED_SEARCH=true` and log in as the `assistant` persona.

#### Analysis workbench

On the Explorer the assistant can also run analysis code: cells, tables and figures, a download of the code, and closing the session. The small panel above the search sums each run up in one line; the cells and the session controls are in the workspace, a full-page view of the same chat that the panel's "Open workspace" button opens. The workspace is also there without the workbench, for plain chat. The button reads "Results ready" (or "Needs a look" after a failed cell) when a reply brings output, and never opens the workspace by itself. A reply the service marks `unfinished` (it ran out of steps but kept what it had) gets a Continue button that sends "continue"; send a message containing `unfinished` to the mock server to see it. `workbenchEnabled()` (same file) turns it on:

- The `ENABLE_ANALYSIS_WORKBENCH` feature flag (off by default) and the assistant on for the Explorer. The API has no separate workbench privilege, so `ASSISTED_SEARCH` is the one that counts.
- The backend's `AI_WORKBENCH_ENABLED` (with `AI_ENABLED`); with either off the workbench endpoints answer 404.

The chat then uses `/picsure/ai/workbench/chat` instead of `/picsure/ai/chat`. The endpoints the UI calls and the shapes it expects are in `src/lib/assistedSearch/workbench/api.ts` and `types.ts`; the API sides are proposed in `docs/secure-analysis-workbench/tracker/` and until they are built the UI runs on the mock server. Tables and figures are view-only, a UI promise and not a control: anything on screen can be copied.

To try it with the mock server (`pnpm run mock-api`), set `VITE_ENABLE_ASSISTED_SEARCH=true` and `VITE_ENABLE_ANALYSIS_WORKBENCH=true`, log in as the `assistant` persona, and send a message containing `analyse`, `plot`, `table` or `cell`.

While a workbench turn runs, the chat asks `GET /picsure/ai/workbench/chat/{requestId}` every 2 seconds what it has done so far and shows it above "Thinking…": the assistant's updates, and each cell as running or finished. The reply replaces it. If the request itself gives up after 60 seconds, the polling carries on until the reply is stored, and each new cell or update restarts that wait. Send `slow analysis` to the mock server to see it. The reply keeps the updates above its text.

A researcher can also attach a research paper (PDF, up to 10 MB) to the conversation. It is uploaded to `POST /picsure/ai/workbench/paper`, without its file name, and every later message then names it by `paperId`. A conversation takes one paper; a new conversation or closing the session drops it. The paper's id, file name and page count are kept in session storage with the thread. When the service no longer has the paper (a 410 `paper_gone`), the chat says so and offers the attach button again.

### Testing configuration

- **e2e (Playwright):** use `mockApiConfig(page, { features, settings, branding })` from `tests/end-to-end/custom-context.ts` to set per-test feature/setting/branding rows. It works by seeding a cookie that `src/routes/+layout.server.ts` reads and applies to that `BrowserContext`'s requests only — real config, real backend calls, and other concurrent tests are unaffected. The override is only honored when the app is built/served with `--mode test` (how Playwright's `webServer` always runs it); it's inert in dev and production builds.
- **Component tests (Vitest):** call `applyConfig(rows)` (from `#lib/config/config.svelte.ts`) with raw `ConfigObject[]` rows to exercise the real API-row mapping/precedence pipeline, or mutate `config.features`/`config.settings`/`config.branding` fields directly for values not resolvable from API rows (e.g. `config.branding.explorePage.resultInfo`, sourced from `configuration.json`). `tests/support/setup.ts` calls `resetConfig()` after every test automatically, so tests don't need to clean up after themselves.

## Project Structure

### Tech Stack

- **[SvelteKit](https://kit.svelte.dev/)** — framework (routing, SSR, layouts)
- **[Skeleton v3](https://v3.skeleton.dev/)** — UI component library
- **[Tailwind CSS](https://tailwindcss.com/)** — utility-first styling
- **[Playwright](https://playwright.dev/)** — integration testing
- **[Vitest](https://vitest.dev/)** — unit and component testing

### Routing

Routes use SvelteKit's [layout groups](https://kit.svelte.dev/docs/advanced-routing#advanced-layouts) to enforce access control at each level:

```
src/routes/
├── (authentication)/     # Login pages
└── (picsure)/            # Main app shell
    ├── (public)/         # Open-access routes (explorer, discover, help, dashboard)
    └── (authorized)/     # Requires a valid auth token
        └── (admin)/      # Admin-only (user management, roles, connections)
```

- **(public)** routes are what users see in `open` and `explore` auth modes — accessible without logging in.
- **(authorized)** routes require a valid token. The layout file at this level checks token presence and expiration, redirecting to login if needed.
- **(admin)** routes are restricted to users with admin privileges.

Auth is enforced by layout files (`+layout.ts`) at each group level, using SvelteKit's cascading layout pattern.

### Source Organization

```
src/lib/
├── api/           # Backend transport, paths and resource modules
├── auth/          # Session, tokens, login providers, nav
├── config/        # Runtime configuration (features, settings, branding)
├── query/         # Cohort domain: filters, logic tree, query building, counts
├── explorer/      # Search and explore, advanced filtering, export, genomic, variant, visualizations
├── datasets/      # Named datasets
├── admin/         # Administration pages' state and components
├── banners/       # Site banners and their admin
├── shell/         # App frame used by the layouts
├── ui/            # Design-system primitives (import only ui/, utils/ and packages)
├── utils/         # Generic helpers (import only utils/ and packages)
├── telemetry/     # Logging
├── server/        # Cross-cutting server-only code
└── assets/
```

Each feature folder holds its model, state, components and tests. Tests sit next to the code they
cover (`foo.test.ts` for the Vitest `node` project, `Foo.svelte.test.ts` for `client`). Code used by a
single route sits in that route's folder. `tests/` holds the Playwright suite (`end-to-end/`) and shared
test support (`support/`: setup, mock data, fixtures).

## Development

### Commands

| Command                          | What it does                                                                      |
| -------------------------------- | --------------------------------------------------------------------------------- |
| `pnpm run dev`                   | Start dev server with hot reload                                                  |
| `pnpm run build`                 | Production build                                                                  |
| `pnpm run preview`               | Preview the production build locally                                              |
| `pnpm run check`                 | Svelte and TypeScript checks, plus a check that every `vi.mock` path resolves     |
| `pnpm run check:watch`           | `svelte-check`, re-run on file changes                                            |
| `pnpm run format`                | Format code with Prettier                                                         |
| `pnpm run lint`                  | Lint with Prettier + ESLint                                                       |
| `pnpm run clean`                 | `format` + `lint`                                                                 |
| `pnpm run test`                  | Run all tests (`test:vitest` + `test:integration`)                                |
| `pnpm run test:vitest`           | Run unit + component tests (Vitest)                                               |
| `pnpm run test:unit`             | Run the Vitest `node` project (`*.test.ts`)                                       |
| `pnpm run test:component`        | Run the Vitest `client` project (`*.svelte.test.ts`)                              |
| `pnpm run test:integration`      | Run integration/e2e tests (Playwright, all browsers)                              |
| `pnpm run test:integration:slim` | Playwright, Chromium only, minimal reporter, `--retries=1` — faster local/CI runs |
| `pnpm run playwright`            | Open Playwright's UI mode against the built app                                   |
| `pnpm run playwright:dev`        | Playwright UI mode against the dev server (`PLAYWRIGHT_DEV=1`)                    |
| `pnpm run precommit`             | `format` + `lint` + `check` + `test` — the full pre-PR check                      |

### Before Submitting

Run all checks before submitting a PR:

```bash
pnpm run precommit
```

### Integration Tests

If this is your first time running integration tests, install Playwright browsers:

```bash
pnpx playwright install
```

Playwright serves the app on port 4173. Set `E2E_PORT` to use another port, e.g. when two checkouts run e2e at
the same time: Playwright reuses any server already on its port, so the second run would test the first one's build.

## Contributing

Please refer to [CONTRIBUTING](https://github.com/hms-dbmi/pic-sure/blob/main/CONTRIBUTING.md) for guidelines on how to contribute, submit issues, and propose improvements.

Also refer to our [Code of Conduct](https://github.com/hms-dbmi/pic-sure/blob/main/CODE_OF_CONDUCT.md).

## Support

- [PIC-SURE User Guide](https://pic-sure.gitbook.io/pic-sure)
- [GitHub Discussions](https://github.com/hms-dbmi/PIC-SURE-Frontend/discussions)
- Email: [avillach_lab_developers@googlegroups.com](mailto:avillach_lab_developers@googlegroups.com)
