import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sendChat: vi.fn(),
  sendWorkbenchChat: vi.fn(),
  fetchChatResult: vi.fn(async () => undefined),
  fetchWorkbenchResult: vi.fn(),
  uploadPaper: vi.fn(async () => ({ paperId: 'p1', pages: 2 })),
  page: { url: new URL('http://localhost/explorer'), data: { mode: 'explorer' } },
}));

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('$app/state', () => ({ page: mocks.page }));
vi.mock('./api.ts', () => ({
  sendChat: mocks.sendChat,
  fetchChatResult: mocks.fetchChatResult,
}));
vi.mock('./workbench/api.ts', () => ({
  sendWorkbenchChat: mocks.sendWorkbenchChat,
  fetchWorkbenchResult: mocks.fetchWorkbenchResult,
  uploadPaper: mocks.uploadPaper,
}));
vi.mock('./screen.svelte.ts', () => ({
  readScreen: () => ({
    query: { select: [], phenotypicClause: null, genomicFilters: [] },
    facets: [],
    search: '',
  }),
  applyScreen: vi.fn(async () => {}),
  watchScreen: () => () => {},
}));
vi.mock('#lib/telemetry/logger.ts', () => ({
  log: vi.fn(),
  createLog: (category: string, event: string, data?: unknown) => ({ category, event, data }),
  getPageContext: () => 'explorer',
  registerSignedInUser: vi.fn(),
  registerAssociatedStudies: vi.fn(),
}));

import { applyConfig, resetConfig } from '#lib/config/config.svelte.ts';
import { session } from '#lib/auth/session.svelte.ts';
import { PicsurePrivileges } from '#lib/auth/model/privilege.ts';
import { chat } from './session.ts';

const on = (name: string) => ({ name, value: 'true' });

describe('which endpoint the chat uses', () => {
  beforeEach(() => {
    chat.reset();
    sessionStorage.clear();
    mocks.sendChat.mockReset().mockResolvedValue({ response: 'plain' });
    mocks.sendWorkbenchChat.mockReset().mockResolvedValue({ response: 'workbench' });
    session.setToken('token');
    session.user = { privileges: [PicsurePrivileges.ASSISTED_SEARCH] };
  });
  afterEach(() => {
    session.clear();
    resetConfig();
  });

  it('is the plain chat with the workbench flag off', async () => {
    applyConfig({ features: [on('ENABLE_ASSISTED_SEARCH')], settings: [], branding: [] });
    await chat.send('hello');
    expect(mocks.sendChat).toHaveBeenCalledTimes(1);
    expect(mocks.sendWorkbenchChat).not.toHaveBeenCalled();
  });

  it('fetches a stored reply from the workbench endpoint after a refresh, with the flag on', async () => {
    mocks.fetchWorkbenchResult.mockReset().mockResolvedValue({ response: 'back' });
    applyConfig({
      features: [on('ENABLE_ASSISTED_SEARCH'), on('ENABLE_ANALYSIS_WORKBENCH')],
      settings: [],
      branding: [],
    });
    await chat.send('hello');
    // A refresh starts with an empty thread and the saved one in session storage.
    chat.messages = [];
    await chat.restore();
    expect(mocks.fetchWorkbenchResult).toHaveBeenCalledTimes(1);
    expect(chat.messages.at(-1)?.text).toBe('back');
  });

  it('is the plain chat on Discover, even with the workbench flag on', async () => {
    applyConfig({
      features: [
        on('ENABLE_ASSISTED_SEARCH'),
        on('ENABLE_ASSISTED_SEARCH_DISCOVER'),
        on('ENABLE_ANALYSIS_WORKBENCH'),
      ],
      settings: [],
      branding: [],
    });
    mocks.page.data.mode = 'discover';

    await chat.send('how many?');

    expect(mocks.sendChat).toHaveBeenCalledOnce();
    expect(mocks.sendWorkbenchChat).not.toHaveBeenCalled();
    mocks.page.data.mode = 'explorer';
  });

  it('is the workbench chat with the flag on', async () => {
    applyConfig({
      features: [on('ENABLE_ASSISTED_SEARCH'), on('ENABLE_ANALYSIS_WORKBENCH')],
      settings: [],
      branding: [],
    });
    await chat.send('hello');
    expect(mocks.sendWorkbenchChat).toHaveBeenCalledTimes(1);
    expect(mocks.sendChat).not.toHaveBeenCalled();
  });

  describe('while a turn runs', () => {
    const progress = { cells: [], updates: [{ text: 'Loading the cohort' }] };
    let answer: (reply: { response: string }) => void;

    beforeEach(() => {
      vi.useFakeTimers();
      const reply = new Promise((resolve) => (answer = resolve));
      mocks.sendChat.mockReturnValue(reply);
      mocks.sendWorkbenchChat.mockReturnValue(reply);
      mocks.fetchChatResult.mockClear();
      mocks.fetchWorkbenchResult.mockReset().mockImplementation(async (_id, _signal, report) => {
        report(progress);
        return undefined;
      });
    });
    afterEach(() => vi.useRealTimers());

    it('follows it with the workbench flag on', async () => {
      applyConfig({
        features: [on('ENABLE_ASSISTED_SEARCH'), on('ENABLE_ANALYSIS_WORKBENCH')],
        settings: [],
        branding: [],
      });
      const turn = chat.send('analyse');
      await vi.advanceTimersByTimeAsync(2_000);
      expect(chat.progress).toEqual(progress);
      answer({ response: 'done' });
      await turn;
      expect(chat.progress).toBeUndefined();
    });

    it('asks nothing for the plain chat', async () => {
      applyConfig({ features: [on('ENABLE_ASSISTED_SEARCH')], settings: [], branding: [] });
      const turn = chat.send('hello');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(mocks.fetchChatResult).not.toHaveBeenCalled();
      expect(mocks.fetchWorkbenchResult).not.toHaveBeenCalled();
      answer({ response: 'plain' });
      await turn;
    });
  });
});
