import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('$app/env', () => ({ browser: true }));
let mockMode: 'explorer' | 'discover' = 'explorer';
vi.mock('$app/state', () => ({
  page: {
    get data() {
      return { mode: mockMode };
    },
  },
}));

const mockState = vi.hoisted(() => ({
  requestSpy: vi.fn(),
  logSpy: vi.fn(),
  consentsSettledSpy: vi.fn().mockResolvedValue(undefined),
  showAccessUnavailableSpy: vi.fn(),
  accessUnavailable: false,
  consentedStudies: [] as string[],
}));

vi.mock('#lib/api/client.ts', () => ({ request: mockState.requestSpy }));

vi.mock('#lib/auth/accessUnavailable.ts', () => ({
  ACCESS_UNAVAILABLE_MESSAGE: 'Access unavailable',
  showAccessUnavailable: mockState.showAccessUnavailableSpy,
}));
vi.mock('#lib/auth/session.svelte.ts', () => ({
  session: {
    get accessUnavailable() {
      return mockState.accessUnavailable;
    },
    get consentedStudies() {
      return mockState.consentedStudies;
    },
    consentsSettled: mockState.consentsSettledSpy,
  },
}));

vi.mock('#lib/telemetry/logger.ts', () => ({
  log: mockState.logSpy,
  createLog: vi.fn((category: string, event: string, data?: unknown) => ({
    category,
    event,
    data,
  })),
}));

import type { DictionaryFacetResult } from '#lib/api/picsure/dictionary.types.ts';
import { config } from '#lib/config/config.svelte.ts';
import {
  SUMMARY_BATCH_SIZE,
  conceptLookup,
  searchFacets,
  searchDictionary,
} from '#lib/explorer/Dictionary.ts';

function facetResponse(categoryName: string, zeroCountFacet = 'empty'): DictionaryFacetResult[] {
  return [
    {
      name: categoryName,
      display: categoryName,
      description: '',
      facets: [
        { name: 'live', display: 'live', description: '', count: 5, category: categoryName },
        {
          name: zeroCountFacet,
          display: zeroCountFacet,
          description: '',
          count: 0,
          category: categoryName,
        },
      ],
    },
  ] as unknown as DictionaryFacetResult[];
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'debug').mockImplementation(() => {});
  mockState.requestSpy.mockReset();
  mockState.logSpy.mockClear();
  mockMode = 'explorer';
  mockState.consentsSettledSpy.mockClear();
  mockState.consentedStudies = ['phs000001'];
});
afterEach(() => {
  vi.mocked(console.log).mockRestore();
  vi.mocked(console.debug).mockRestore();
});

describe('searchFacets', () => {
  it('sends the term and facets and links each facet to its category', async () => {
    const response = facetResponse('demographics');
    mockState.requestSpy.mockResolvedValueOnce(response);

    const result = await searchFacets('age', []);

    expect(mockState.requestSpy).toHaveBeenCalledWith(
      'picsure/dictionary/facets',
      expect.objectContaining({ body: expect.objectContaining({ search: 'age', facets: [] }) }),
    );
    expect(result[0].facets[0].categoryRef).toEqual({
      name: 'demographics',
      display: 'demographics',
      description: '',
    });
  });

  it('forwards the abort signal to the facets request', async () => {
    mockState.requestSpy.mockResolvedValueOnce(facetResponse('demographics'));
    const controller = new AbortController();

    await searchFacets('age', [], { signal: controller.signal });

    expect(mockState.requestSpy).toHaveBeenCalledWith(
      'picsure/dictionary/facets',
      expect.objectContaining({ method: 'POST', auth: 'open', signal: controller.signal }),
    );
  });

  it('rethrows an abort without logging it as a failure', async () => {
    const abortError = Object.assign(new Error('aborted'), { name: 'AbortError' });
    mockState.requestSpy.mockRejectedValueOnce(abortError);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(searchFacets('age', [])).rejects.toThrow('aborted');
    expect(consoleError).not.toHaveBeenCalled();

    consoleError.mockRestore();
  });

  it('still logs a genuine failure', async () => {
    mockState.requestSpy.mockRejectedValueOnce(new Error('boom'));
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(searchFacets('age', [])).rejects.toThrow('boom');
    expect(consoleError).toHaveBeenCalled();

    consoleError.mockRestore();
  });
});

describe('searchDictionary', () => {
  it('forwards the page and the abort signal to the concepts request', async () => {
    mockState.requestSpy.mockResolvedValueOnce({ content: [], totalElements: 0 });
    const controller = new AbortController();

    await searchDictionary(
      'age',
      [],
      { pageNumber: 0, pageSize: 10 },
      { signal: controller.signal },
    );

    expect(mockState.requestSpy).toHaveBeenCalledWith('picsure/dictionary/concepts', {
      method: 'POST',
      query: { page_number: 0, page_size: 10 },
      body: expect.objectContaining({ search: 'age' }),
      auth: 'open',
      signal: controller.signal,
    });
  });

  it('sends no signal when none is given', async () => {
    mockState.requestSpy.mockResolvedValueOnce({ content: [], totalElements: 0 });

    await searchDictionary('age', [], { pageNumber: 0, pageSize: 10 });

    expect(mockState.requestSpy).toHaveBeenCalledWith(
      'picsure/dictionary/concepts',
      expect.objectContaining({ signal: undefined }),
    );
  });
});

describe('consents follow the explore mode', () => {
  it('sends the consented studies from explorer', async () => {
    mockState.requestSpy
      .mockResolvedValueOnce({ content: [], totalElements: 0 })
      .mockResolvedValueOnce([]);

    await searchDictionary('age', [], { pageNumber: 0, pageSize: 10 });
    await searchFacets('age', []);

    expect(mockState.requestSpy.mock.calls.map(([, opts]) => opts.body.consents)).toEqual([
      ['phs000001'],
      ['phs000001'],
    ]);
  });

  it('never sends consents from discover, even for a signed-in user', async () => {
    mockMode = 'discover';
    mockState.requestSpy
      .mockResolvedValueOnce({ content: [], totalElements: 0 })
      .mockResolvedValueOnce([]);

    await searchDictionary('age', [], { pageNumber: 0, pageSize: 10 });
    await searchFacets('age', []);

    expect(mockState.requestSpy).toHaveBeenCalledTimes(2);
    for (const [, opts] of mockState.requestSpy.mock.calls) {
      expect(opts.body).not.toHaveProperty('consents');
    }
    expect(mockState.consentsSettledSpy).not.toHaveBeenCalled();
  });

  it('fails closed in explorer when access is unavailable instead of sending no consents', async () => {
    mockState.accessUnavailable = true;
    try {
      await expect(searchFacets('age', [])).rejects.toThrow('Access unavailable');
      expect(mockState.requestSpy).not.toHaveBeenCalled();
    } finally {
      mockState.accessUnavailable = false;
    }
  });
});

describe('conceptLookup', () => {
  it('reads an any-record-of filter back from its concept tree at full depth', async () => {
    const conceptPath = '\\phs1\\visits\\';
    mockState.requestSpy.mockResolvedValueOnce({ conceptPath, children: [] });

    await conceptLookup.getConceptTree('phs1', conceptPath);

    expect(mockState.requestSpy).toHaveBeenCalledWith(
      expect.stringContaining('phs1'),
      expect.objectContaining({ query: { depth: 100 }, body: conceptPath }),
    );
  });

  it('looks up many concepts in batches, keyed by the paths as given', async () => {
    const paths = Array.from({ length: SUMMARY_BATCH_SIZE + 1 }, (_, i) => `\\\\phs1\\\\v${i}\\\\`);
    mockState.requestSpy.mockImplementation(async (_path: string, { body }: { body: string[] }) =>
      body.map((conceptPath) => ({ conceptPath })),
    );

    const found = await conceptLookup.getConceptSummaries(paths);

    expect(mockState.requestSpy).toHaveBeenCalledTimes(2);
    expect(mockState.requestSpy.mock.calls.map(([, { body }]) => body.length)).toEqual([
      SUMMARY_BATCH_SIZE,
      1,
    ]);
    expect(mockState.requestSpy.mock.calls[0][1].body[0]).toBe('\\phs1\\v0\\');
    expect(found.get(paths[0])).toEqual({ conceptPath: '\\phs1\\v0\\' });
    expect(found.size).toBe(paths.length);
  });

  it('answers a cached concept without asking for it, and leaves out an unknown one', async () => {
    const cached = '\\phs1\\cached\\';
    const unknown = '\\phs1\\unknown\\';
    mockState.requestSpy.mockResolvedValueOnce({ conceptPath: cached, values: ['a'] });
    await conceptLookup.getConceptDetails(cached, 'phs1');
    mockState.requestSpy.mockResolvedValueOnce([]);

    const found = await conceptLookup.getConceptSummaries([cached, unknown]);

    expect(mockState.requestSpy).toHaveBeenLastCalledWith(
      'picsure/dictionary/concepts/detail',
      expect.objectContaining({ method: 'POST', body: [unknown] }),
    );
    expect(found.get(cached)).toEqual({ conceptPath: cached, values: ['a'] });
    expect(found.has(unknown)).toBe(false);
  });

  it('skips the lookup for the bypass paths configured now, not at load', () => {
    const saved = config.settings.dataset.bypassConceptLookup;
    config.settings.dataset.bypassConceptLookup = ['\\_studies_consents\\'];
    try {
      expect(conceptLookup.bypassConceptLookup).toEqual(['\\_studies_consents\\']);
    } finally {
      config.settings.dataset.bypassConceptLookup = saved;
    }
  });
});
