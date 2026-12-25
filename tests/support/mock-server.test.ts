import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Picsure, PicsurePaths, Psama } from '#lib/api/paths.ts';
import { decodeSession } from '#lib/api/openSession.ts';
import { dispatch, hasRoute } from '../end-to-end/mock-server/router';
import '../end-to-end/mock-server/index';

let server: Server;
let origin: string;

beforeAll(async () => {
  server = createServer((req, res) => void dispatch(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise((resolve) => server.close(resolve)));
beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${origin}/${path}`, {
    method,
    body: body === undefined || typeof body === 'string' ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let data: Json = text;
  try {
    data = JSON.parse(text);
  } catch {
    // a text answer, such as a CSV file
  }
  return { status: res.status, data };
}
const get = async (path: string) => (await call('GET', path)).data;
const post = async (path: string, body?: unknown) => (await call('POST', path, body)).data;

const search = (term: string, extra: object = {}, page = 'page_number=0&page_size=10') =>
  post(`${Picsure.Concepts}?${page}`, { search: term, facets: [], ...extra });
const filter = (conceptPath: string, extra: object = {}) => ({
  phenotypicFilterType: 'FILTER',
  conceptPath,
  not: false,
  ...extra,
});
const count = (phenotypicClause: object | null, extra: object = {}) =>
  post(Picsure.QuerySync, { query: { expectedResultType: 'COUNT', phenotypicClause, ...extra } });

const strings = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : typeof value === 'function'
      ? [value('sample', 'publish')]
      : Object.values(value as object).flatMap(strings);

describe('route coverage', () => {
  // Some paths are bases, only ever called with a segment after them.
  it.each([...new Set([Picsure, PicsurePaths, Psama].flatMap(strings))])('mocks %s', (path) => {
    const mocked = [path, `${path}/sample`, `${path}/latest`].some((p) => hasRoute(`/${p}`));
    expect(mocked).toBe(true);
  });
});

describe('dictionary', () => {
  it('returns only concepts that match the search term', async () => {
    const all = await search('');
    const smoking = await search('smok');
    expect(smoking.totalElements).toBeGreaterThan(0);
    expect(smoking.totalElements).toBeLessThan(all.totalElements);
    for (const c of smoking.content) expect(JSON.stringify(c).toLowerCase()).toContain('smok');
    expect((await search('no such variable')).content).toEqual([]);
  });

  it('pages without overlap', async () => {
    const first = await search('', {}, 'page_number=0&page_size=5');
    const second = await search('', {}, 'page_number=1&page_size=5');
    expect(first.content).toHaveLength(5);
    const paths = [...first.content, ...second.content].map((c: Json) => c.conceptPath);
    expect(new Set(paths).size).toBe(10);
  });

  it('gives each facet the count that selecting it returns', async () => {
    const categories = await post(Picsure.Facets, { search: '', facets: [] });
    const flat = categories.flatMap((c: Json) =>
      c.facets.flatMap((f: Json) => [f, ...(f.children ?? [])]),
    );
    expect(flat.length).toBeGreaterThan(5);
    for (const facet of flat) {
      expect((await search('', { facets: [facet] })).totalElements).toBe(facet.count);
    }
  });

  it('hides studies outside the given consents', async () => {
    const { consents } = await get(Psama.User.Consents);
    const open = await search('');
    const consented = await search('', { consents });
    expect(consented.totalElements).toBeGreaterThan(0);
    expect(consented.totalElements).toBeLessThan(open.totalElements);
  });

  it('gives the noScope persona consents, since an empty list would show every study', async () => {
    const { consents: usual } = await get(Psama.User.Consents);
    await post(`${Psama.Auth}/mock`, { persona: 'noScope' });
    const { consents } = await get(Psama.User.Consents);
    await post(`${Psama.Auth}/mock`, { persona: 'general' });
    expect(consents).not.toHaveLength(0);
    expect(consents).toEqual(usual);
  });

  it('answers detail, hierarchy and tree for the concept asked about', async () => {
    const all = await search('', {}, 'page_number=0&page_size=1000');
    for (const { conceptPath, dataset } of all.content) {
      const detail = await post(`${Picsure.Concept.Detail}/${dataset}`, conceptPath);
      expect(detail).toMatchObject({ conceptPath, dataset, study: { ref: dataset } });
      const hierarchy = await post(`${Picsure.Concept.Hierarchy}/${dataset}`, conceptPath);
      expect(hierarchy.at(-1).conceptPath).toBe(conceptPath);
      const tree = await post(`${Picsure.Concept.Tree}/${dataset}?depth=2`, conceptPath);
      expect(JSON.stringify(tree)).toContain(JSON.stringify(conceptPath));
    }
    expect((await call('POST', `${Picsure.Concept.Detail}/x`, '\\x\\')).status).toBe(404);
  });

  it('filters genes by the search text', async () => {
    const { results, total } = await get(`${Picsure.SearchValues}?query=brca&page=1&size=5`);
    expect(results).toHaveLength(5);
    expect(total).toBeGreaterThan(5);
    for (const gene of results) expect(gene).toContain('BRCA');
  });

  it('gives every dashboard row its own drawer', async () => {
    const { rows } = await get(Picsure.Dashboard);
    for (const row of rows) {
      const drawer = await get(PicsurePaths.dashboardDrawer(row.dataset_id));
      expect(drawer.studyAbbreviation).toBe(row.abbreviation);
    }
  });
});

describe('queries', () => {
  async function sample(type: string) {
    const { consents } = await get(Psama.User.Consents);
    const all = await search('', { consents }, 'page_number=0&page_size=1000');
    return all.content.find((c: Json) => c.type === type);
  }

  it('narrows the count as filters are added', async () => {
    const { conceptPath, values } = await sample('Categorical');
    const everyone = await count(null);
    const some = await count(filter(conceptPath, { values }));
    const fewer = await count(filter(conceptPath, { values: values.slice(0, 1) }));
    expect(some).toBeLessThan(everyone);
    expect(fewer).toBeLessThan(some);
    expect(fewer).toBeGreaterThan(0);
  });

  it('adds up OR and intersects AND', async () => {
    const { conceptPath, values } = await sample('Categorical');
    const clauses = [
      filter(conceptPath, { values: [values[0]] }),
      filter(conceptPath, { values: [values[1]] }),
    ];
    const group = (operator: string) =>
      count({ operator, not: false, phenotypicClauses: clauses }) as Promise<number>;
    const single = await count(clauses[0]);
    expect(await group('OR')).toBeGreaterThan(single);
    expect(await group('AND')).toBeLessThan(single);
  });

  it('plots each filtered variable, and only those', async () => {
    const categorical = await sample('Categorical');
    const { conceptPath, min, max } = await sample('Continuous');
    const query = {
      phenotypicClause: {
        operator: 'AND',
        not: false,
        phenotypicClauses: [
          filter(categorical.conceptPath, { values: categorical.values.slice(0, 2) }),
          filter(conceptPath, { min: min + 1 }),
        ],
      },
    };
    const plots = await post(Picsure.Visualization.Distributions, { query });
    expect(plots.categoricalData.map((d: Json) => d.conceptPath)).toEqual([
      categorical.conceptPath,
    ]);
    expect(Object.keys(plots.categoricalData[0].categoricalMap)).toEqual(
      categorical.values.slice(0, 2),
    );
    expect(plots.continuousData.map((d: Json) => d.conceptPath)).toEqual([conceptPath]);
    const bins = Object.keys(plots.continuousData[0].continuousMap);
    expect(Number(bins[0].split(' - ')[0])).toBe(min + 1);
    expect(Number(bins.at(-1)?.split(' - ')[1])).toBe(max);
    const open = await post(Picsure.Visualization.DistributionsOpen, { query });
    expect(open.categoricalData[0].obfuscated).toBe(true);
  });

  it('obfuscates open counts', async () => {
    const counts = await post(Picsure.QueryOpenSync, {
      query: { expectedResultType: 'CROSS_COUNT', phenotypicClause: null },
    });
    expect(counts['\\_studies_consents\\']).toMatch(/^\d+ ±3$/);
  });

  it('saves the submitted query as a dataset and exports its variables', async () => {
    const { conceptPath, values } = await sample('Categorical');
    const query = {
      expectedResultType: 'DATAFRAME',
      select: [conceptPath],
      phenotypicClause: filter(conceptPath, { values }),
      genomicFilters: [],
    };
    const { picsureResultId } = await post(Picsure.Query, { query });
    expect((await get(PicsurePaths.queryStatus(picsureResultId))).status).toBe('AVAILABLE');
    const [header, ...rows] = (await get(PicsurePaths.queryResult(picsureResultId))).split('\n');
    expect(header).toContain(conceptPath);
    expect(rows.length).toBeGreaterThan(1);
    const saved = await post(Picsure.NamedDataSet, { queryId: picsureResultId, name: 'Mine' });
    expect(saved).toMatchObject({ name: 'Mine', query: { uuid: picsureResultId } });
    expect(JSON.parse(saved.query.query).query.select).toEqual([conceptPath]);
    expect(await get(PicsurePaths.namedDataSet(saved.uuid))).toEqual(saved);
  });
});

describe('banners', () => {
  const draft = {
    htmlContent: '<p>Hi</p>',
    title: 'New',
    appearance: 'PRIMARY',
    icon: 'NONE',
    dismissible: true,
    audience: 'EVERYONE',
    placement: 'SITE_TOP',
    pageTargets: [{ kind: 'ALL' }],
    startAt: null,
    endAt: null,
  };
  const activeIds = async () => (await get(Picsure.Banners.Active)).map((b: Json) => b.uuid);

  it('starts with every lifecycle', async () => {
    const lifecycles = (await get(Picsure.Banners.Manage)).map((b: Json) => b.lifecycle);
    expect([...new Set(lifecycles)].sort()).toEqual([
      'ACTIVE',
      'DISABLED',
      'EXPIRED',
      'SAVED',
      'SCHEDULED',
    ]);
  });

  it('follows a banner from draft to archive', async () => {
    const saved = await post(PicsurePaths.savedBanners, draft);
    expect(saved).toMatchObject({ lifecycle: 'SAVED', priority: null });
    expect(await activeIds()).not.toContain(saved.uuid);

    const published = await post(PicsurePaths.banner(saved.uuid, 'publish'), draft);
    expect(published.lifecycle).toBe('ACTIVE');
    expect(await activeIds()).toContain(saved.uuid);
    expect((await call('POST', PicsurePaths.banner(saved.uuid, 'archive'))).status).toBe(409);

    expect((await post(PicsurePaths.banner(saved.uuid, 'disable'))).lifecycle).toBe('DISABLED');
    expect(await activeIds()).not.toContain(saved.uuid);

    const restored = await post(PicsurePaths.banner(saved.uuid, 'restore'), draft);
    expect(restored).toMatchObject({ lifecycle: 'ACTIVE', restoredFromUuid: saved.uuid });
    const managed = (await get(Picsure.Banners.Manage)).map((b: Json) => b.uuid);
    expect(managed).toContain(restored.uuid);
    expect(managed).not.toContain(saved.uuid);
  });

  it('reorders', async () => {
    const orderable = (await get(Picsure.Banners.Manage))
      .filter((b: Json) => ['ACTIVE', 'SCHEDULED'].includes(b.lifecycle))
      .map((b: Json) => b.uuid)
      .reverse();
    const { data } = await call('PUT', PicsurePaths.bannerOrder, { bannerUuids: orderable });
    expect(data.map((b: Json) => b.uuid)).toEqual(orderable);
  });
});

describe('API keys and sessions', () => {
  it('lists, mints and revokes', async () => {
    const list = (type: string, size = 5) =>
      get(`${Psama.ApiKey.Admin}?page=0&size=${size}&keyType=${type}`);
    const users = await list('USER');
    expect(users.keys).toHaveLength(5);
    expect(users.totalCount).toBeGreaterThan(5);

    const minted = await post(Psama.ApiKey.Platform, {
      name: 'CI',
      email: 'ci@example.org',
      neverExpires: true,
    });
    expect(minted).toMatchObject({ keyType: 'PLATFORM', expiresAt: null });
    expect(minted.apiKey).toContain(`picsure_p_${minted.displayPrefix}`);
    expect((await list('PLATFORM')).keys[0].uuid).toBe(minted.uuid);
    const revoked = await call('PUT', `${Psama.ApiKey.Admin}/${minted.uuid}/revoke`);
    expect(revoked.data.revokedAt).toBeTruthy();

    const own = await post(Psama.Open.ApiKey, { captchaToken: null, name: null, email: null });
    expect(own.keyType).toBe('USER');
    expect((await list('USER')).keys[0].uuid).toBe(own.uuid);
    expect((await call('POST', Psama.ApiKey.Platform, { name: 'x' })).status).toBe(400);
  });

  it('issues a session token the app accepts', async () => {
    const { token } = await post(Psama.Open.Session);
    const claims = decodeSession(token);
    expect(claims?.exp).toBeGreaterThan(Date.now() / 1000);
  });
});

it('serves a document for every service in the documentation registry', async () => {
  const names = (await get(Picsure.OpenApi)).map((s: Json) => s.name);
  expect(names).toEqual(
    expect.arrayContaining(['dictionary', 'hpds-query-service', 'hpds-open-access']),
  );
  for (const name of names) {
    const doc = await get(PicsurePaths.openApiDocument(name));
    expect(doc.openapi).toMatch(/^3\./);
    expect(Object.keys(doc.paths).length).toBeGreaterThan(0);
  }
});
