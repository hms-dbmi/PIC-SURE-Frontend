// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';

const api = vi.hoisted(() => ({
  fetchView: vi.fn(),
  downloadCode: vi.fn(),
  closeWorkbenchSession: vi.fn(),
}));
vi.mock('../workbench/api.ts', () => api);
vi.mock('#lib/telemetry/logger.ts', () => ({
  getPageContext: () => 'explorer',
  registerSignedInUser: vi.fn(),
  registerAssociatedStudies: vi.fn(),
  log: vi.fn(),
  createLog: (eventType: string, action?: string) => ({ event_type: eventType, action }),
}));

import ChatWindow from './ChatWindow.svelte';
import { ChatSession, type ChatDeps } from '../chat.svelte.ts';
import type { ChatResponse, ScreenState } from '../model/types.ts';

const reply: ChatResponse = {
  response: 'Ran it.',
  cells: [
    { cellId: 'c1', language: 'python', code: 'df.head()', outcome: 'SUCCEEDED', viewRef: 'v1' },
  ],
};

function chatSession(response: ChatResponse) {
  const screenState: ScreenState = {
    query: { select: [], phenotypicClause: null, genomicFilters: [] },
    facets: [],
    search: '',
  };
  let id = 0;
  const deps: ChatDeps = {
    readScreen: () => screenState,
    applyScreen: async () => {},
    send: vi.fn(async () => response),
    fetchResult: vi.fn(async () => undefined),
    newId: () => `id-${++id}`,
  };
  return new ChatSession(deps);
}

beforeEach(() => {
  api.fetchView.mockReset().mockResolvedValue([{ kind: 'text', text: 'out' }]);
  api.downloadCode.mockReset().mockResolvedValue(new ArrayBuffer(1));
  api.closeWorkbenchSession.mockReset().mockResolvedValue(undefined);
});

async function ask(chat: ChatSession, workbench = true) {
  render(ChatWindow, { session: chat, workbench });
  await fireEvent.input(screen.getByTestId('explorer-assistant-input'), {
    target: { value: 'analyse' },
  });
  await fireEvent.keyDown(screen.getByTestId('explorer-assistant-input'), { key: 'Enter' });
  await screen.findByTestId('workbench-cells');
}

describe('ChatWindow workbench actions', () => {
  it('shows none when the workbench is off for the page, even for a reply with cells', async () => {
    await ask(chatSession(reply), false);
    expect(screen.queryByTestId('workbench-actions')).toBeNull();
  });

  it('shows none before any code has run', () => {
    render(ChatWindow, { session: chatSession(reply), workbench: true });
    expect(screen.queryByTestId('workbench-actions')).toBeNull();
  });

  it('offers download and close after code ran, and on close shows the closed state everywhere', async () => {
    await ask(chatSession(reply));
    await waitFor(() => expect(screen.getByTestId('workbench-text')).toBeTruthy());
    expect(screen.getByTestId('workbench-actions')).toBeTruthy();

    await fireEvent.click(screen.getByTestId('workbench-close'));
    await fireEvent.click(
      await screen.findByText('Close session', { selector: 'button:not([data-testid])' }),
    );
    await waitFor(() => expect(screen.getByTestId('workbench-session-closed')).toBeTruthy());
    expect(screen.getByTestId('workbench-closed')).toBeTruthy();
    expect(screen.queryByTestId('workbench-text')).toBeNull();
    expect(screen.queryByTestId('workbench-actions')).toBeNull();
    expect(screen.getByTestId('workbench-cell-code').textContent).toContain('df.head()');
  });
});

describe('ChatWindow while a turn runs', () => {
  function slowSession() {
    let answer!: (r: ChatResponse) => void;
    const deps: ChatDeps = {
      readScreen: () => ({
        query: { select: [], phenotypicClause: null, genomicFilters: [] },
        facets: [],
        search: '',
      }),
      applyScreen: async () => {},
      send: () => new Promise((resolve) => (answer = resolve)),
      fetchResult: async (_id, _signal, onprogress) => {
        onprogress?.({
          cells: [{ language: 'python', code: 'time.sleep(20)', status: 'running' }],
          updates: [{ text: 'Loading the cohort' }],
        });
        return undefined;
      },
      followProgress: () => true,
      pollMs: 5,
      newId: () => crypto.randomUUID(),
    };
    return { chat: new ChatSession(deps), finish: () => answer(reply) };
  }

  it('shows the update and the running cell above "Thinking…", and only until the reply', async () => {
    const { chat, finish } = slowSession();
    render(ChatWindow, { session: chat, workbench: true });
    const turn = chat.send('analyse');

    const update = await screen.findByTestId('workbench-update');
    expect(update.textContent).toContain('Loading the cohort');
    expect(screen.getByTestId('workbench-cell-code').textContent).toContain('time.sleep(20)');
    expect(screen.getByTestId('workbench-progress')).toBeTruthy();
    expect(
      update.compareDocumentPosition(screen.getByTestId('explorer-assistant-thinking')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    finish();
    await turn;
    await waitFor(() => expect(screen.queryByTestId('workbench-turn-progress')).toBeNull());
    expect(screen.queryByTestId('workbench-update')).toBeNull();
    expect(screen.getByTestId('workbench-cell-code').textContent).toContain('df.head()');
  });

  it('adds nothing to the plain chat', async () => {
    const { chat, finish } = slowSession();
    render(ChatWindow, { session: chat, workbench: false });
    const turn = chat.send('hello');
    await screen.findByTestId('explorer-assistant-thinking');
    expect(screen.queryByTestId('workbench-turn-progress')).toBeNull();
    finish();
    await turn;
  });
});
