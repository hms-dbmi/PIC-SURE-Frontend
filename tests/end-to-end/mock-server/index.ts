/**
 * Standalone mock API for local dev (`npm run dev`). Playwright tests mock each route
 * themselves per-test (see custom-context.ts) and don't need this - it exists because
 * `vite dev` alone has no backend to talk to, so every page that fetches data errors out.
 *
 * Run with `npm run mock-api`, then enable the matching proxy in vite.config.ts (already
 * wired up) so `/picsure` and `/psama` requests reach this server instead of failing.
 *
 * Responses are built from tests/support/mock-data.ts so dev and e2e stay backed by the
 * same fixtures. Coverage favors "good enough to click through the app" over exactly
 * replicating backend business logic (search relevance, filter math, real query execution).
 */
import { createServer } from 'node:http';
import zlib from 'node:zlib';
import { Picsure, Psama } from '../../../src/lib/api/paths';
import {
  datasetDetails,
  searchResults,
  facetsResponse,
  detailResponseCat,
  hierarchyResponse,
  mockDashboard,
  mockConsents,
  mockToken,
  picsureUser,
  userTypes,
  geneValues,
  geneValuesPage2,
  geneValuesPage3,
  variantDataAggregate,
  variantDataFull,
  newDatasetResponse,
  availableDatasetResponse,
} from '../../support/mock-data';
import { on, json, text, noContent, dispatch } from './router';
import { state, nextId } from './state';
import type { Indexable } from '../../../src/lib/utils/objects';

const PORT = Number(process.env.MOCK_API_PORT ?? 9000);

const path = (p: string) => `/${p}`;

// Both Concept.Detail and Concept.Tree key their fixtures by concept path, but the
// request body only sometimes carries one - fall back to matching on :dataset, then to
// a fixed default, so every dataset renders something while browsing locally.
function lookupConcept(
  map: Indexable,
  conceptPath: string | undefined,
  dataset: string,
  fallback: unknown,
) {
  const byPath = conceptPath ? map[conceptPath] : undefined;
  const byDataset = Object.values(map).find((c) => (c as { dataset?: string }).dataset === dataset);
  return byPath ?? byDataset ?? fallback;
}

/* ---------------------------------------------------------------------------------------
 * Dictionary / search / facets
 * ------------------------------------------------------------------------------------- */

on('POST', path(Picsure.Concepts), ({ res }) => {
  // Real relevance ranking/filtering isn't reproduced - always return the same fixture
  // page, which is enough to render the results table while browsing locally.
  json(res, searchResults);
});

on('POST', path(Picsure.Facets), ({ res }) => {
  json(res, facetsResponse);
});

on('POST', path(`${Picsure.Concept.Detail}/:dataset`), ({ params, body, res }) => {
  const conceptPath = typeof body === 'string' ? body : undefined;
  json(res, lookupConcept(datasetDetails.concepts, conceptPath, params.dataset, detailResponseCat));
});

on('POST', path(`${Picsure.Concept.Hierarchy}/:dataset`), ({ res }) => {
  json(res, hierarchyResponse);
});

on('POST', path(`${Picsure.Concept.Tree}/:dataset`), ({ params, body, res }) => {
  const conceptPath = typeof body === 'string' ? body : undefined;
  const fallback = Object.values(datasetDetails.tree)[0];
  json(res, lookupConcept(datasetDetails.tree, conceptPath, params.dataset, fallback));
});

on('GET', path(Picsure.Concept.Tree), ({ res }) => {
  json(res, Object.values(datasetDetails.tree));
});

on('GET', path(`${Picsure.DashboardDrawer}/:datasetId`), ({ params, res }) => {
  const row = mockDashboard.rows.find((r) => r.dataset_id === params.datasetId);
  json(res, row ?? mockDashboard.rows[0]);
});

on('GET', path(Picsure.Dashboard), ({ res }) => {
  json(res, mockDashboard);
});

on('GET', path(Picsure.SearchValues), ({ query, res }) => {
  const page = query.get('page') ?? '1';
  const byPage: Record<string, unknown> = {
    '1': geneValues,
    '2': geneValuesPage2,
    '3': geneValuesPage3,
  };
  json(res, byPage[page] ?? { results: [], page: Number(page), total: geneValues.total });
});

/* ---------------------------------------------------------------------------------------
 * Query execution (cross counts, patient counts, variant counts/export, dataframe export)
 * ------------------------------------------------------------------------------------- */

interface QueryV3SyncBody {
  query?: { expectedResultType?: string };
}

function crossCountMap(): Record<string, string> {
  return {
    '\\_studies_consents\\': '458917 ±3',
    '\\_studies_consents\\open_access-1000Genomes\\': '6267',
    '\\_studies_consents\\phs001\\': '12 ±3',
  };
}

function handleQuerySync({
  body,
  res,
}: {
  body: unknown;
  res: import('node:http').ServerResponse;
}) {
  const expectedResultType = (body as QueryV3SyncBody | undefined)?.query?.expectedResultType;
  switch (expectedResultType) {
    case 'COUNT':
      json(res, 4217);
      return;
    case 'CROSS_COUNT':
    case 'OBSERVATION_CROSS_COUNT':
      json(res, crossCountMap());
      return;
    case 'VARIANT_COUNT_FOR_QUERY':
      json(res, { count: 42 });
      return;
    case 'AGGREGATE_VCF_EXCERPT':
      text(res, variantDataAggregate);
      return;
    case 'VCF_EXCERPT':
      text(res, variantDataFull);
      return;
    default:
      json(res, {});
  }
}

on('POST', path(Picsure.QuerySync), handleQuerySync);
on('POST', path(Picsure.QueryOpenSync), handleQuerySync);

on('POST', path(Picsure.Visualization.Distributions), ({ res }) => {
  json(res, {
    categoricalData: [
      {
        conceptPath: datasetDetails.paths.GENDER,
        title: 'STUDY123: GENDER',
        continuous: false,
        categoricalMap: {
          Male: { count: 120, display: '120', variance: null },
          Female: { count: 130, display: '130', variance: null },
          Undisclosed: { count: 5, display: '5', variance: null },
        },
        obfuscated: false,
        xaxisName: 'GENDER',
        yaxisName: 'Number of Participants',
        chartWidth: 500,
        chartHeight: 600,
      },
    ],
    continuousData: [
      {
        conceptPath: datasetDetails.paths.HEIGHT,
        title: 'STUDY123: HEIGHT',
        continuous: true,
        continuousMap: {
          '0.0 - 100.0': { count: 40, display: '40', variance: null },
          '100.0 - 200.0': { count: 90, display: '90', variance: null },
          '200.0 - 300.0': { count: 35, display: '35', variance: null },
        },
        obfuscated: false,
        xaxisName: 'HEIGHT',
        yaxisName: 'Number of Participants',
        chartWidth: 500,
        chartHeight: 600,
      },
    ],
  });
});

on('POST', path(Picsure.Query), ({ res }) => {
  json(res, { ...newDatasetResponse, picsureResultId: nextId() });
});

on('GET', path(`${Picsure.Query}/:id/status`), ({ res }) => {
  json(res, availableDatasetResponse);
});

on('GET', path(`${Picsure.Query}/:id/result`), ({ res }) => {
  text(res, variantDataAggregate);
});

on('GET', path(`${Picsure.Query}/:id/signed-url`), ({ res }) => {
  json(res, { signedUrl: 'https://example.invalid/mock-export/signed-url' });
});

/* ---------------------------------------------------------------------------------------
 * Saved datasets
 * ------------------------------------------------------------------------------------- */

on('GET', path(Picsure.NamedDataSet), ({ res }) => {
  json(res, state.datasets);
});

on('GET', path(`${Picsure.NamedDataSet}/:uuid`), ({ params, res }) => {
  const found = state.datasets.find((d) => d.uuid === params.uuid);
  json(res, found ?? state.datasets[0]);
});

on('POST', path(Picsure.NamedDataSet), ({ body, res }) => {
  const request = body as { queryId?: string; name?: string };
  const created = structuredClone(state.datasets[0]);
  created.uuid = nextId();
  created.name = request.name ?? created.name;
  created.archived = false;
  state.datasets.push(created);
  json(res, created);
});

on('PUT', path(`${Picsure.NamedDataSet}/:uuid`), ({ params, body, res }) => {
  const index = state.datasets.findIndex((d) => d.uuid === params.uuid);
  const update = body as { name?: string; archived?: boolean };
  if (index === -1) {
    json(res, { error: 'dataset not found' }, 404);
    return;
  }
  state.datasets[index] = {
    ...state.datasets[index],
    ...(update.name !== undefined ? { name: update.name } : {}),
    ...(update.archived !== undefined ? { archived: update.archived } : {}),
  };
  json(res, state.datasets[index]);
});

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
 * (admin|super|general|noScope|assistant|noTOS) one of two ways:
 *   - via the MOCK provider: set VITE_AUTH_PROVIDER_MODULE_<name>_PERSONA in .env
 *   - via the localStorage-token shortcut: set MOCK_USER_PERSONA before `npm run mock-api`
 * ------------------------------------------------------------------------------------- */

const personas: Record<string, unknown> = {
  admin: { ...picsureUser, ...userTypes.adminUser },
  super: { ...picsureUser, ...userTypes.superUser },
  general: { ...picsureUser, ...userTypes.generalUser },
  noScope: { ...picsureUser, ...userTypes.noScopeUser },
  assistant: { ...picsureUser, ...userTypes.assistantUser },
  noTOS: { ...picsureUser, ...userTypes.noTOS },
};

function userForPersona(persona: string | undefined | null): unknown {
  const user = (persona && personas[persona]) || picsureUser;
  return state.acceptedTOS ? { ...(user as object), acceptedTOS: true } : user;
}

on('GET', path(Psama.User.Me), ({ query, res }) => {
  json(res, userForPersona(query.get('persona') ?? state.persona));
});

on('GET', path(Psama.User.Refresh), ({ res }) => {
  json(res, { userLongTermToken: mockToken });
});

on('GET', path(Psama.User.Consents), ({ res }) => {
  json(res, { consents: mockConsents });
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
 * Assisted search chat (needs ENABLE_ASSISTED_SEARCH=true, e.g. VITE_ENABLE_ASSISTED_SEARCH, and a persona holding an
 * assisted-search privilege: `assistant`)
 *
 * Replies are canned and picked by whole-word keyword in the message, not by a model, first
 * match wins in this order:
 *   "search ..." / "find ..." -> sets the search term     "nhanes" / "facet" -> selects a facet
 *   "select" / "variable" -> sets the query's select list      "link" -> a markdown link
 *   "slow" -> answers after 5s (try stop/refresh)               "error" -> 500
 * Each case has a few wordings picked at random; anything else gets a random plain-text
 * reply. Replies are kept by requestId so a refresh can recover one through
 * GET /picsure/ai/chat/:requestId; reusing a requestId is a 422.
 * ------------------------------------------------------------------------------------- */

interface ChatBody {
  message?: string;
  requestId?: string;
}

interface ChatReply {
  unfinished?: boolean;
  report?: 'available' | 'ready';
  response: string;
  facets?: { category: string; name: string }[];
  search?: string;
  query?: { select: string[]; phenotypicClause: null; genomicFilters: never[] };
  cohortLoads?: { rows: number; columns: number }[];
  cells?: {
    cellId: string;
    language: 'python';
    code: string;
    outcome: 'SUCCEEDED' | 'ERRORED' | 'TIMED_OUT';
    viewRef?: string;
    change?: { kind: 'replaced'; by: string } | { kind: 'dropped' };
  }[];
}

// Bounded so a long-running mock doesn't grow forever; the oldest entries drop first.
const CHAT_HISTORY_MAX = 200;
const chatReplies = new Map<string, ChatReply>();
const chatPending = new Set<string>();
const chatFailed = new Set<string>();
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const pick = <T>(options: T[]): T => options[Math.floor(Math.random() * options.length)];

const fallbackReplies = [
  'I can help you find variables and studies. Try asking about a topic, like *blood pressure* or *smoking history*.',
  "I'm not sure what you're looking for yet. Could you name a **study**, a **variable**, or a **condition**?",
  "I couldn't match that to anything in the dictionary. Try different wording, or ask me to *find* a term.",
  'Happy to help narrow this down. Which **dataset** or **phenotype** are you most interested in?',
  'I can search the data dictionary, select studies, or add variables to your export. What would you like to do?',
];

function cannedReply(message: string): ChatReply {
  const lower = message.toLowerCase();
  const term = /\b(?:search|find)\s+(?:for\s+)?(.+)/i.exec(message)?.[1]?.trim();
  if (term) {
    return {
      response: pick([
        `Searching for **${term}**.`,
        `Here's what I found for **${term}**.`,
        `Let me look up **${term}** in the dictionary.`,
      ]),
      search: term,
    };
  }
  if (/\b(nhanes|facets?)\b/.test(lower)) {
    return {
      response: pick([
        'Showing **NHANES** studies.',
        "I've filtered the results to the **National Health and Nutrition Examination Survey**.",
        'Done - the **NHANES** study is now selected in the facet sidebar.',
      ]),
      facets: [{ category: 'study_ids_dataset_ids', name: 'study2' }],
    };
  }
  if (/\b(select|variables?)\b/.test(lower)) {
    return {
      response: pick([
        'Added `GENDER` to your selected variables.',
        "I've selected **GENDER** for your export.",
        'Okay, `GENDER` is now part of your selection.',
      ]),
      query: { select: [datasetDetails.paths.GENDER], phenotypicClause: null, genomicFilters: [] },
    };
  }
  if (/\blinks?\b/.test(lower)) {
    return {
      response: pick([
        'See [the docs](https://example.org/docs) for more.',
        'The [user guide](https://example.org/guide) covers this in detail.',
      ]),
    };
  }
  return { response: pick(fallbackReplies) };
}

on('POST', path(Picsure.Chat), async ({ body, res }) => {
  const { message, requestId } = (body ?? {}) as ChatBody;
  if (typeof message !== 'string' || !message.trim()) {
    json(res, { error: 'message is required' }, 400);
    return;
  }
  if (requestId && (chatReplies.has(requestId) || chatPending.has(requestId))) {
    json(res, { error: 'requestId already used' }, 422);
    return;
  }
  const lower = message.toLowerCase();
  if (requestId) chatPending.add(requestId);
  try {
    if (/\berror\b/.test(lower)) {
      if (requestId) {
        chatFailed.add(requestId);
        if (chatFailed.size > CHAT_HISTORY_MAX)
          chatFailed.delete(chatFailed.values().next().value!);
      }
      json(res, { error: 'Mock chat failure' }, 500);
      return;
    }
    await sleep(/\bslow\b/.test(lower) ? 5000 : 600);
    const reply = cannedReply(message);
    if (requestId) {
      chatReplies.set(requestId, reply);
      if (chatReplies.size > CHAT_HISTORY_MAX) chatReplies.delete(chatReplies.keys().next().value!);
    }
    json(res, reply);
  } finally {
    if (requestId) chatPending.delete(requestId);
  }
});

on('GET', path(`${Picsure.Chat}/:requestId`), ({ params, res }) => {
  const reply = chatReplies.get(params.requestId);
  if (reply) json(res, reply);
  else if (chatFailed.has(params.requestId)) json(res, { error: 'Mock chat failure' }, 500);
  else noContent(res, 202);
});

/* ---------------------------------------------------------------------------------------
 * Analysis workbench chat (needs ENABLE_ASSISTED_SEARCH and ENABLE_ANALYSIS_WORKBENCH, and the `assistant` persona)
 *
 * POST /picsure/ai/workbench/chat answers like the plain chat, and a message with "analy", "plot",
 * "table" or "cell" also gets cells: one with a table, one with a figure, one with text, one with a
 * withheld item, one that timed out, one replaced and one dropped (the replaced one's output is gone,
 * a 404), and a cohort load. Each cell's output is served by GET /picsure/ai/workbench/view/:ref.
 * GET /picsure/ai/workbench/download?conversationId=&format=ipynb|py returns the kept code of a
 * conversation that has had a workbench turn, and format=report a draft report once a message with
 * "draft report" has been answered (every analysis reply says one is available); DELETE /picsure/ai/workbench/session closes the
 * session, after which every view is a 404 until the next workbench turn. Replies are kept by
 * requestId like the plain chat. A message with "slow" is answered after 6s; until then
 * GET /picsure/ai/workbench/chat/:requestId is a 202 with one update and a cell that runs for 4s.
 * POST /picsure/ai/workbench/paper reads any file as a paper of 25 pages, or refuses it as locked when
 * it contains "locked". A message with a paperId is slow, and its reply repeats the update.
 * ------------------------------------------------------------------------------------- */

function histogramPng(): string {
  const width = 240;
  const height = 140;
  const bars = [30, 55, 90, 120, 100, 70, 40, 20];
  const barWidth = 24;
  const raw = Buffer.alloc((width * 3 + 1) * height, 255);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0; // filter: none
    bars.forEach((h, i) => {
      if (height - 10 - y > h || y >= height - 10) return;
      for (let x = 12 + i * (barWidth + 1); x < 12 + i * (barWidth + 1) + barWidth; x++) {
        raw.set([58, 110, 180], row + 1 + x * 3);
      }
    });
  }
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
}
const HISTOGRAM_PNG = histogramPng();

const workbenchViews: Record<string, unknown[]> = {
  'view-table': [
    {
      kind: 'table',
      columns: [{ name: 'age' }, { name: 'sex' }],
      rows: Array.from({ length: 120 }, (_, i) => [20 + (i % 60), i % 2 ? 'F' : 'M']),
      totalRows: 120,
      truncated: false,
    },
  ],
  'view-figure': [{ kind: 'figure', png: HISTOGRAM_PNG, alt: 'Age distribution' }],
  'view-text': [
    {
      kind: 'text',
      text: '/tmp/ipykernel_1/1.py:1: FutureWarning: The default of observed=False is deprecated.',
      stream: 'stderr',
    },
    { kind: 'text', text: 'mean age: 44.2', stream: 'stdout' },
  ],
  'view-withheld': [{ kind: 'withheld', reason: 'It listed one row per participant.' }],
};

const UNFINISHED_REPLY =
  'I reached the step limit for this message before the analysis was finished. Say "continue" to carry on.';

const workbenchReply = (message: string): ChatReply => {
  if (/draft report/i.test(message))
    return { response: 'The draft report is ready to download.', report: 'ready' };
  if (/unfinished/i.test(message)) return { response: UNFINISHED_REPLY, unfinished: true };
  if (!/analy|plot|table|\bcell/i.test(message)) return cannedReply(message);
  const code = (cellId: string, text: string) => ({
    cellId,
    language: 'python' as const,
    code: text,
    outcome: 'SUCCEEDED' as const,
  });
  return {
    response: 'I loaded your cohort and ran the analysis.',
    report: 'available',
    cohortLoads: [{ rows: 1204, columns: 7 }],
    cells: [
      { ...code('c1', 'df.head(120)'), viewRef: 'view-table' },
      { ...code('c2', 'df.age.plot.hist()'), viewRef: 'view-figure' },
      { ...code('c3', 'print(df.age.mean())'), viewRef: 'view-text' },
      { ...code('c4', 'df.dump()'), viewRef: 'view-withheld' },
      { ...code('c5', 'while True: pass'), outcome: 'TIMED_OUT' as const },
      { ...code('c6', 'df.old()'), viewRef: 'view-gone', change: { kind: 'replaced', by: 'c7' } },
      { ...code('c7', 'df.new()'), change: { kind: 'dropped' } },
    ],
  };
};

const workbenchReplies = new Map<string, ChatReply>();

/** When each slow turn that is still being answered began, by requestId. */
const workbenchRunning = new Map<string, number>();
const SLOW_TURN_MS = 6000;
const SLOW_CELL_MS = 4000;

const WORKBENCH_UPDATES = [
  { text: 'Your cohort has **1,204** participants. Running the analysis now.' },
];

const workbenchProgress = (startedAt: number) => {
  const cell = { language: 'python', code: 'df.head(120)' };
  return {
    cells: [
      Date.now() - startedAt < SLOW_CELL_MS
        ? { ...cell, status: 'running' }
        : { ...cell, cellId: 'c1', status: 'done', outcome: 'SUCCEEDED', viewRef: 'view-table' },
    ],
    updates: WORKBENCH_UPDATES,
  };
};

const workbenchConversations = new Set<string>();
/** Conversations whose last analysis has a draft report. */
const workbenchReports = new Set<string>();
let workbenchSessionClosed = false;

on('POST', path(Picsure.WorkbenchChat), async ({ body, res }) => {
  const { message, requestId } = (body ?? {}) as ChatBody;
  if (typeof message !== 'string' || !message.trim()) {
    json(res, { error: 'message is required' }, 400);
    return;
  }
  if (requestId && workbenchReplies.has(requestId)) {
    json(res, { error: 'requestId already used' }, 422);
    return;
  }
  if (requestId && workbenchRunning.has(requestId)) {
    json(res, { message: 'This message is still being answered' }, 409);
    return;
  }
  const conversationId = (body as { conversationId?: string }).conversationId;
  if (conversationId) workbenchConversations.add(conversationId);
  workbenchSessionClosed = false;
  const paperId = (body as { paperId?: string }).paperId;
  const slow = Boolean(paperId) || /\bslow\b/i.test(message);
  if (slow && requestId) workbenchRunning.set(requestId, Date.now());
  await sleep(slow ? SLOW_TURN_MS : 600);
  const reply = paperId
    ? { ...workbenchReply('analyse'), updates: WORKBENCH_UPDATES }
    : workbenchReply(message);
  if (conversationId && reply.report === 'ready') workbenchReports.add(conversationId);
  else if (conversationId && reply.report) workbenchReports.delete(conversationId);
  if (requestId) {
    workbenchReplies.set(requestId, reply);
    if (workbenchReplies.size > CHAT_HISTORY_MAX)
      workbenchReplies.delete(workbenchReplies.keys().next().value!);
    workbenchRunning.delete(requestId);
  }
  json(res, reply);
});

on('GET', path(`${Picsure.WorkbenchChat}/:requestId`), ({ params, res }) => {
  const reply = workbenchReplies.get(params.requestId);
  const startedAt = workbenchRunning.get(params.requestId);
  if (reply) json(res, reply);
  else if (startedAt) json(res, workbenchProgress(startedAt), 202);
  else noContent(res, 202);
});

const workbenchPapers = new Set<string>();

on('POST', path(Picsure.WorkbenchPaper), async ({ query, body, res }) => {
  const conversationId = query.get('conversationId') ?? '';
  await sleep(600);
  const refuse = (errorType: string, message: string) => json(res, { errorType, message }, 422);
  if (workbenchPapers.has(conversationId)) {
    refuse(
      'paper_already_attached',
      'This conversation already has a paper. Start a new conversation to use a different one.',
    );
  } else if (String(body).includes('locked')) {
    refuse('paper_locked', 'This PDF is password-protected or locked.');
  } else {
    workbenchPapers.add(conversationId);
    json(res, { paperId: `paper-${workbenchPapers.size}`, pages: 25 });
  }
});

on('GET', path(`${Picsure.WorkbenchView}/:ref`), ({ params, res }) => {
  const items = workbenchViews[params.ref];
  if (workbenchSessionClosed) {
    json(res, { error: 'The session is closed' }, 404);
    return;
  }
  if (items) json(res, { items });
  else json(res, { error: 'This view is gone' }, 404);
});

const KEPT_CODE = ['df.head(120)', 'df.age.plot.hist()', 'print(df.age.mean())'];

function notebookOf(code: string[]): string {
  return JSON.stringify({
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { kernelspec: { name: 'python3', display_name: 'Python 3', language: 'python' } },
    cells: code.map((source) => ({
      cell_type: 'code',
      metadata: {},
      execution_count: null,
      outputs: [],
      source,
    })),
  });
}

function reportNotebook(): string {
  const notebook = JSON.parse(notebookOf(['df.age.plot.hist()']));
  const markdown = (source: string) => ({ cell_type: 'markdown', metadata: {}, source });
  const [chart] = notebook.cells;
  chart.outputs = [
    { output_type: 'display_data', metadata: {}, data: { 'image/png': HISTOGRAM_PNG } },
  ];
  const headings = ['Introduction', 'Methods', 'Results', 'Discussion', 'Conclusion', 'References'];
  notebook.cells = [
    markdown('# Age in the cohort'),
    ...headings.flatMap((h) =>
      h === 'Results' ? [markdown(`## ${h}`), chart] : [markdown(`## ${h}`)],
    ),
  ];
  return JSON.stringify(notebook);
}

on('GET', path(Picsure.WorkbenchDownload), ({ query, res }) => {
  const conversationId = query.get('conversationId') ?? '';
  const format = query.get('format');
  if (!workbenchConversations.has(conversationId) || workbenchSessionClosed) {
    json(res, { message: 'No analysis session for this conversation.' }, 404);
    return;
  }
  if (format !== 'ipynb' && format !== 'py' && format !== 'report') {
    json(res, { message: 'format must be ipynb, py or report' }, 400);
    return;
  }
  if (format === 'report' && !workbenchReports.has(conversationId)) {
    json(res, { message: 'There is no draft report ready. Ask the assistant to write one.' }, 422);
    return;
  }
  const body =
    format === 'report'
      ? reportNotebook()
      : format === 'py'
        ? KEPT_CODE.join('\n\n') + '\n'
        : notebookOf(KEPT_CODE);
  res.writeHead(200, { 'content-type': 'application/octet-stream' });
  res.end(body);
});

on('DELETE', path(Picsure.WorkbenchSession), ({ res }) => {
  workbenchPapers.clear();
  workbenchSessionClosed = true;
  res.writeHead(204);
  res.end();
});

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

const server = createServer((req, res) => {
  void dispatch(req, res);
});

server.listen(PORT, () => {
  console.log(`[mock-api] listening on http://localhost:${PORT}`);
  console.log('[mock-api] enable the proxy block in vite.config.ts, then run `npm run dev`');
});
