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

function chatSession(response: ChatResponse, over: Partial<ChatDeps> = {}) {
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
    ...over,
  };
  return new ChatSession(deps);
}

beforeEach(() => {
  api.fetchView.mockReset().mockResolvedValue([{ kind: 'text', text: 'out' }]);
  api.downloadCode.mockReset().mockResolvedValue(new ArrayBuffer(1));
  api.closeWorkbenchSession.mockReset().mockResolvedValue(undefined);
});

const open = () => fireEvent.click(screen.getByTestId('explorer-assistant-open-workspace'));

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

  it('offers download and close, in the workspace only, after code ran, and on close shows the closed state everywhere', async () => {
    await ask(chatSession(reply));
    expect(screen.queryByTestId('workbench-actions')).toBeNull();
    await open();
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

describe('ChatWindow draft report', () => {
  it('asks the assistant for one, then offers it, and neither once the session is closed', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ ...reply, report: 'available' })
      .mockResolvedValueOnce({ response: 'It is ready.', report: 'ready' });
    const chat = chatSession(reply, { send });
    await ask(chat);
    // In the small panel too, not only the workspace.
    await fireEvent.click(screen.getByTestId('workbench-report'));
    expect(send.mock.lastCall![0].message).toBe('Write a draft report of this analysis.');
    await screen.findByTestId('workbench-download-report');
    expect(screen.queryByTestId('workbench-report')).toBeNull();

    chat.markWorkbenchClosed();
    await waitFor(() => expect(screen.queryByTestId('workbench-download-report')).toBeNull());
  });
});

describe('ChatWindow next step', () => {
  const continues = () => screen.queryAllByTestId('explorer-assistant-continue');

  it('offers a report beside a single Continue while there is more to do, and neither during a turn', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce({ ...reply, unfinished: true, report: 'available' })
      .mockReturnValueOnce(new Promise(() => {}));
    await ask(chatSession(reply, { send }));
    expect(screen.getByTestId('workbench-report')).toBeTruthy();
    expect(continues()).toHaveLength(1);
    await fireEvent.click(continues()[0]);
    expect(send.mock.lastCall![0].message).toBe('continue');
    expect(document.activeElement).toBe(screen.getByTestId('explorer-assistant-input'));
    expect(screen.queryByTestId('workbench-next-step')).toBeNull();
  });

  it('keeps Continue under the reply when there is no report to offer', async () => {
    await ask(chatSession({ ...reply, unfinished: true }));
    expect(screen.queryByTestId('workbench-next-step')).toBeNull();
    expect(continues()).toHaveLength(1);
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

  it('shows the update and the running cell above the status, and only until the reply', async () => {
    const { chat, finish } = slowSession();
    render(ChatWindow, { session: chat, workbench: true });
    const turn = chat.send('analyse');
    await open();

    const update = await screen.findByTestId('workbench-update');
    expect(update.textContent).toContain('Loading the cohort');
    expect(screen.getByTestId('workbench-cell-code').textContent).toContain('time.sleep(20)');
    expect(screen.getByTestId('workbench-progress')).toBeTruthy();
    expect(screen.getByTestId('explorer-assistant-thinking')).toHaveTextContent('Running cell 1…');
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

  it('names the running cell in the small panel, without its code', async () => {
    const { chat, finish } = slowSession();
    render(ChatWindow, { session: chat, workbench: true });
    const turn = chat.send('analyse');
    await screen.findByTestId('workbench-update');
    expect(screen.getByTestId('explorer-assistant-thinking')).toHaveTextContent('Running cell 1…');
    expect(screen.queryByTestId('workbench-progress')).toBeNull();
    expect(screen.queryByTestId('workbench-cell-code')).toBeNull();
    finish();
    await turn;
  });

  it('numbers cells through the conversation: finished, running and failed', async () => {
    let next: Promise<ChatResponse> = Promise.resolve(reply);
    const chat = chatSession(reply, {
      send: () => next,
      fetchResult: async (_id, _signal, onprogress) => {
        onprogress?.({
          cells: [{ language: 'python', code: 'df.mean()', status: 'running' }],
          updates: [],
        });
        return undefined;
      },
      followProgress: () => true,
      pollMs: 5,
    });
    render(ChatWindow, { session: chat, workbench: true });
    await chat.send('analyse');

    let answer!: (r: ChatResponse) => void;
    next = new Promise((resolve) => (answer = resolve));
    const turn = chat.send('continue');
    await waitFor(() =>
      expect(screen.getByTestId('explorer-assistant-thinking')).toHaveTextContent(
        'Running cell 2…',
      ),
    );
    await open();
    const numbers = () =>
      screen.getAllByTestId('workbench-cell-number').map((el) => el.textContent?.trim());
    expect(numbers()).toEqual(['Cell 1', 'Cell 2']);

    answer({
      response: 'It failed, then ran too long.',
      cells: [
        {
          cellId: 'c2',
          language: 'python',
          code: 'df.mean()',
          outcome: 'ERRORED',
          change: { kind: 'replaced', by: 'c3' },
        },
        { cellId: 'c3', language: 'python', code: 'df.age.mean()', outcome: 'TIMED_OUT' },
      ],
    });
    await turn;
    await waitFor(() => expect(numbers()).toEqual(['Cell 1', 'Cell 3', 'Cell 2']));
    expect(screen.getByTestId('workbench-change')).toHaveTextContent('Replaced by cell 3');

    await fireEvent.click(screen.getByTestId('explorer-assistant-back'));
    expect(screen.getByTestId('workbench-summary-failure')).toHaveTextContent(
      'Cell 3 hit the time limit',
    );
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

describe('ChatWindow with a paper', () => {
  const file = new File(['%PDF-1.7'], 'paper.pdf', { type: 'application/pdf' });

  it('has no attach control with the workbench off', () => {
    render(ChatWindow, { session: chatSession(reply), workbench: false });
    expect(screen.queryByTestId('workbench-paper-attach')).toBeNull();
  });

  it('holds the message until the paper is read, then shows the paper above the input', async () => {
    let finish!: (p: { paperId: string; pages: number }) => void;
    const chat = chatSession(reply, {
      uploadPaper: () => new Promise((resolve) => (finish = resolve)),
    });
    render(ChatWindow, { session: chat, workbench: true });
    const box = screen.getByTestId<HTMLTextAreaElement>('explorer-assistant-input');
    await fireEvent.input(box, { target: { value: 'reproduce it' } });
    const attach = chat.attachPaper(file);
    const send = screen.getByTestId<HTMLButtonElement>('explorer-assistant-send');
    await waitFor(() => expect(send.disabled).toBe(true));
    await fireEvent.keyDown(box, { key: 'Enter' });
    expect(box.value).toBe('reproduce it');
    expect(chat.messages).toHaveLength(0);
    expect(screen.queryByTestId('explorer-assistant-stop')).toBeNull();

    finish({ paperId: 'p1', pages: 25 });
    await attach;
    await waitFor(() => expect(send.disabled).toBe(false));
    const order = [...document.querySelectorAll('[data-testid]')].map((e) =>
      e.getAttribute('data-testid'),
    );
    expect(order).toContain('workbench-paper');
    expect(order.indexOf('workbench-paper')).toBeLessThan(
      order.indexOf('explorer-assistant-input'),
    );
  });

  it('can start over to use another paper before any message', async () => {
    const chat = chatSession(reply, { uploadPaper: async () => ({ paperId: 'p1', pages: 1 }) });
    render(ChatWindow, { session: chat, workbench: true });
    const fresh = screen.getByTestId<HTMLButtonElement>('explorer-assistant-new');
    expect(fresh.disabled).toBe(true);
    await chat.attachPaper(file);
    await waitFor(() => expect(fresh.disabled).toBe(false));
  });
});

describe('ChatWindow small panel', () => {
  const items = [
    { kind: 'table', columns: [], rows: [], totalRows: 0, truncated: false },
    { kind: 'figure', png: 'AA==' },
  ];

  it('sums up what the code produced, and opens it without loading it again', async () => {
    api.fetchView.mockResolvedValue(items);
    const chat = chatSession(reply);
    await ask(chat);
    const summary = screen.getByTestId('workbench-summary');
    await waitFor(() => expect(summary.textContent).toContain('Ran 1 cell: 1 table, 1 figure'));
    expect(screen.queryByTestId('workbench-cell')).toBeNull();
    expect(screen.getByTestId('explorer-assistant-open-workspace').textContent).toContain(
      'Results ready',
    );

    await fireEvent.click(summary);
    expect(chat.workspace).toBe(true);
    expect(screen.getByTestId('workbench-table')).toBeTruthy();
    expect(api.fetchView).toHaveBeenCalledTimes(1);
  });

  it('opens at the reply whose results were asked for', async () => {
    const chat = chatSession(reply);
    await ask(chat);
    await chat.send('more');
    await waitFor(() => expect(screen.getAllByTestId('workbench-summary')).toHaveLength(2));
    const thread = screen.getByTestId('explorer-assistant-thread');
    const scrollTo = vi.fn();
    thread.scrollTo = scrollTo as never;
    const [first] = document.querySelectorAll<HTMLElement>('[data-message]');
    const rect = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(function (this: HTMLElement) {
        return { top: this === first ? 58 : this === thread ? 0 : 900 } as DOMRect;
      });
    await fireEvent.click(screen.getAllByTestId('workbench-summary')[0]);
    await waitFor(() => expect(scrollTo).toHaveBeenLastCalledWith({ top: 50 }));
    rect.mockRestore();
  });

  it('says when the last cell failed, with its error', async () => {
    api.fetchView.mockResolvedValue([
      { kind: 'error', ename: 'KeyError', evalue: "'bmi'", traceback: [] },
    ]);
    await ask(chatSession({ ...reply, cells: [{ ...reply.cells![0], outcome: 'ERRORED' }] }));
    const failure = screen.getByTestId('workbench-summary-failure');
    await waitFor(() => expect(failure.textContent?.trim()).toBe("Cell 1 failed: KeyError: 'bmi'"));
    expect(screen.getByTestId('explorer-assistant-open-workspace').textContent).toContain(
      'Needs a look',
    );
  });

  it('says when the last cell timed out', async () => {
    await ask(chatSession({ ...reply, cells: [{ ...reply.cells![0], outcome: 'TIMED_OUT' }] }));
    expect(screen.getByTestId('workbench-summary-failure').textContent).toMatch(
      /Cell 1 hit the time limit/,
    );
  });
});
