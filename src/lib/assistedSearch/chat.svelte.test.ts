import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ChatSession,
  FALLBACK_ERROR,
  PAPER_ERROR,
  PAPER_GONE_ERROR,
  REPLY_NOT_LOADED,
  REPLY_UNAVAILABLE,
  TIMEOUT_ERROR,
  type ChatDeps,
} from './chat.svelte.ts';
import type { ChatResponse, SavedChat, ScreenState } from './model/types.ts';
import type { TurnProgress } from './workbench/types.ts';

const emptyScreen = (): ScreenState => ({
  query: { select: [], phenotypicClause: null, genomicFilters: [] },
  facets: [],
  search: '',
});

function setup(over: Partial<ChatDeps> = {}) {
  let screen = emptyScreen();
  let id = 0;
  const deps: ChatDeps = {
    readScreen: vi.fn(() => screen),
    applyScreen: vi.fn(async (parts: Partial<ScreenState>) => {
      screen = { ...screen, ...parts };
    }),
    send: vi.fn(async () => ({ response: 'hello' }) as ChatResponse),
    fetchResult: vi.fn(async () => undefined),
    newId: () => `id-${++id}`,
    pollMs: 1,
    maxPolls: 3,
    ...over,
  };
  return { chat: new ChatSession(deps), deps, screenNow: () => screen };
}

describe('ChatSession', () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.restoreAllMocks());

  it('sends the whole screen with a fresh requestId and one conversationId', async () => {
    const { chat, deps } = setup();
    await chat.send('first');
    await chat.send('second');

    const [a, b] = vi.mocked(deps.send).mock.calls.map(([request]) => request);
    expect(a).toMatchObject({ message: 'first', conversationId: 'id-2', requestId: 'id-1' });
    expect(a).toMatchObject({ query: emptyScreen().query, facets: [], search: '' });
    expect(b.conversationId).toBe('id-2');
    expect(b.requestId).not.toBe(a.requestId);
    expect(chat.messages.map((m) => [m.role, m.text])).toEqual([
      ['user', 'first'],
      ['assistant', 'hello'],
      ['user', 'second'],
      ['assistant', 'hello'],
    ]);
  });

  it('ignores blank messages and sends while one is pending', async () => {
    let finish!: (r: ChatResponse) => void;
    const { chat, deps } = setup({
      send: vi.fn(() => new Promise<ChatResponse>((r) => (finish = r))),
    });
    await chat.send('   ');
    const first = chat.send('one');
    await chat.send('two');
    expect(deps.send).toHaveBeenCalledTimes(1);
    finish({ response: 'done' });
    await first;
    expect(chat.pending).toBe(false);
  });

  it('applies only what changed and keeps the prior screen for undo', async () => {
    const { chat, deps, screenNow } = setup({
      send: vi.fn(async () => ({ response: 'ok', search: 'bmi', facets: [] })),
    });
    await chat.send('find bmi');

    expect(deps.applyScreen).toHaveBeenCalledWith({ search: 'bmi' }, expect.any(Function));
    const reply = chat.messages[1];
    expect(reply.changed).toEqual(['search']);
    expect(chat.undoState(reply.id)).toBe('undo');

    await chat.undo(reply.id);
    expect(screenNow().search).toBe('');
    expect(reply.undone).toBe(true);
    expect(chat.undoState(reply.id)).toBe('redo');

    await chat.redo(reply.id);
    expect(screenNow().search).toBe('bmi');
    expect(reply.undone).toBe(false);
    expect(chat.undoState(reply.id)).toBe('undo');
  });

  it('locks undo and redo once the screen is changed by anyone else', async () => {
    let screen = emptyScreen();
    const { chat } = setup({
      readScreen: () => screen,
      applyScreen: async (parts) => {
        screen = { ...screen, ...parts };
      },
      send: vi.fn(async () => ({ response: 'ok', search: 'bmi' })),
    });
    await chat.send('find bmi');
    const reply = chat.messages[1];

    screen = { ...screen, search: 'bmi age' };
    expect(chat.undoState(reply.id)).toBe('locked');
    await chat.undo(reply.id);
    expect(screen.search).toBe('bmi age');
    expect(reply.undone).toBeUndefined();

    screen = { ...screen, search: 'bmi' };
    await chat.undo(reply.id);
    screen = { ...screen, search: 'other' };
    expect(chat.undoState(reply.id)).toBe('locked');
  });

  it('re-reads undo state when the watched screen changes', async () => {
    let notify = () => {};
    const stop = vi.fn();
    const { chat } = setup({
      watch: (onchange) => {
        notify = onchange;
        return stop;
      },
    });
    expect(chat.watch()).toBe(stop);
    notify();
  });

  it('reports what it applied, for a reply and for its undo', async () => {
    const { chat } = setup({ send: vi.fn(async () => ({ response: 'ok', search: 'bmi' })) });
    const onapply = vi.fn();
    chat.onapply = onapply;
    await chat.send('find bmi');
    expect(onapply).toHaveBeenLastCalledWith({ search: 'bmi' });

    await chat.undo(chat.messages[1].id);
    expect(onapply).toHaveBeenLastCalledWith(expect.objectContaining({ search: '' }));
  });

  it('does not report a reply that changed nothing or could not be applied', async () => {
    const same = setup({ send: vi.fn(async () => ({ response: 'ok', search: '' })) });
    same.chat.onapply = vi.fn();
    await same.chat.send('hi');
    expect(same.chat.onapply).not.toHaveBeenCalled();

    const failing = setup({
      send: vi.fn(async () => ({ response: 'ok', search: 'bmi' })),
      applyScreen: vi.fn(async () => {
        throw new Error('nope');
      }),
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    failing.chat.onapply = vi.fn();
    await failing.chat.send('hi');
    expect(failing.chat.onapply).not.toHaveBeenCalled();
  });

  it('gives no undo to a reply that changed nothing', async () => {
    const { chat, deps } = setup({ send: vi.fn(async () => ({ response: 'ok', search: '' })) });
    await chat.send('hi');
    expect(deps.applyScreen).not.toHaveBeenCalled();
    expect(chat.undoState(chat.messages[1].id)).toBe('locked');
  });

  it('allows undoing only the latest change, since a later one moves the screen on', async () => {
    const replies = [
      { response: 'a', search: 'one' },
      { response: 'b', search: 'two' },
    ];
    const { chat } = setup({ send: vi.fn(async () => replies.shift() as ChatResponse) });
    await chat.send('1');
    await chat.send('2');
    const [, first, , second] = chat.messages;
    expect(chat.undoState(first.id)).toBe('locked');
    expect(chat.undoState(second.id)).toBe('undo');
  });

  it('keeps the reply text and flags it when the changes cannot be applied', async () => {
    const { chat } = setup({
      send: vi.fn(async () => ({ response: 'ok', search: 'bmi' })),
      applyScreen: vi.fn(async () => {
        throw new Error('lookup failed');
      }),
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await chat.send('find bmi');
    expect(chat.messages[1]).toMatchObject({ text: 'ok', applyFailed: true });
    expect(chat.undoState(chat.messages[1].id)).toBe('locked');
  });

  it('keeps the service’s notice with the reply, and none when there is none', async () => {
    const notice = 'Your earlier conversation was closed to make room for newer ones.';
    const { chat } = setup({
      send: vi.fn().mockResolvedValueOnce({ response: 'ok', notice }).mockResolvedValue({
        response: 'again',
      }),
    });
    await chat.send('first');
    await chat.send('second');
    expect(chat.messages[1]).toMatchObject({ text: 'ok', notice });
    expect(chat.messages[3]).not.toHaveProperty('notice');
  });

  it('shows the service’s message when it refuses a turn', async () => {
    const { chat } = setup({
      send: vi.fn(async () => {
        throw { status: 400, body: { message: 'message must not be blank' } };
      }),
    });
    await chat.send('x');
    expect(chat.messages[1]).toMatchObject({ text: 'message must not be blank', failed: true });
  });

  it('fetches the stored reply after a dropped connection instead of re-sending', async () => {
    const fetchResult = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ response: 'recovered' });
    const { chat, deps } = setup({
      send: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
      fetchResult,
    });
    await chat.send('hello');
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(fetchResult).toHaveBeenCalledWith(
      chat.messages[0].id,
      expect.any(AbortSignal),
      expect.any(Function),
    );
    expect(chat.messages[1].text).toBe('recovered');
  });

  it('gives up with an error when the stored reply never appears', async () => {
    const { chat } = setup({
      send: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    });
    await chat.send('hello');
    expect(chat.messages[1]).toMatchObject({ text: TIMEOUT_ERROR, failed: true });
    expect(chat.pending).toBe(false);
    expect(chat.recovering).toBe(false);
  });

  it('says plainly that it could not answer when a failure carries no message', async () => {
    const { chat } = setup({
      send: vi.fn(async () => {
        throw { status: 500 };
      }),
    });
    await chat.send('hello');
    expect(chat.messages[1]).toMatchObject({ text: FALLBACK_ERROR, failed: true });
    expect(chat.pending).toBe(false);
  });

  it('error messages point to sending again, not to a retry control', () => {
    for (const text of [FALLBACK_ERROR, TIMEOUT_ERROR]) {
      expect(text).toMatch(/send your message again/);
      expect(text).not.toMatch(/retry|try again|click|button/i);
    }
  });

  it('marks the turn as recovering only while the stored reply is fetched', async () => {
    let seen: boolean | undefined;
    const { chat } = setup({
      send: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
      fetchResult: vi.fn(async () => {
        seen = chat.recovering;
        return { response: 'recovered' };
      }),
    });
    expect(chat.recovering).toBe(false);
    await chat.send('hello');
    expect(seen).toBe(true);
    expect(chat.recovering).toBe(false);
  });

  it('treats a still-running 409 as recoverable but not a 400', async () => {
    const conflict = setup({
      send: vi.fn(async () => {
        throw { status: 409, body: { message: 'in progress' } };
      }),
      fetchResult: vi.fn(async () => ({ response: 'finished' })),
    });
    await conflict.chat.send('x');
    expect(conflict.chat.messages[1].text).toBe('finished');

    const refused = setup({
      send: vi.fn(async () => {
        throw { status: 422, body: { message: 'reused' } };
      }),
    });
    await refused.chat.send('x');
    expect(refused.deps.fetchResult).not.toHaveBeenCalled();
  });

  it('switches to the stored reply once the patience window passes', async () => {
    vi.useFakeTimers();
    const { chat } = setup({
      patienceMs: 100,
      send: vi.fn((_request, signal: AbortSignal) => {
        return new Promise<ChatResponse>((_, reject) =>
          signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
        );
      }),
      fetchResult: vi.fn(async () => ({ response: 'late' })),
    });
    const sent = chat.send('slow');
    await vi.advanceTimersByTimeAsync(200);
    await sent;
    expect(chat.messages[1].text).toBe('late');
  });

  it('adds no error message when the researcher stops the turn', async () => {
    const { chat } = setup({
      send: vi.fn((_request, signal: AbortSignal) => {
        return new Promise<ChatResponse>((_, reject) =>
          signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
        );
      }),
    });
    const sent = chat.send('slow');
    chat.stop();
    await sent;
    expect(chat.messages).toHaveLength(1);
    expect(chat.pending).toBe(false);
  });

  it('reset clears the thread, any error and the pending turn, and stops that turn', async () => {
    let aborted = false;
    let calls = 0;
    const { chat, deps } = setup({
      send: vi.fn((_request, signal: AbortSignal) => {
        if (++calls === 1) return Promise.reject({ status: 400, body: { message: 'refused' } });
        return new Promise<ChatResponse>((_, reject) =>
          signal.addEventListener('abort', () => {
            aborted = true;
            reject(new DOMException('', 'AbortError'));
          }),
        );
      }),
    });
    chat.setOpen(true);
    await chat.send('first');
    expect(chat.messages[1]).toMatchObject({ failed: true });
    const pending = chat.send('second');
    expect(chat.pending).toBe(true);

    chat.reset();
    expect(aborted).toBe(true);
    expect(chat.messages).toEqual([]);
    expect(chat.pending).toBe(false);
    expect(chat.recovering).toBe(false);
    expect(chat.open).toBe(true);

    await pending;
    // The stopped turn leaves nothing behind in the new conversation.
    expect(chat.messages).toEqual([]);
    expect(chat.pending).toBe(false);
    const third = chat.send('third');
    chat.stop();
    await third;
    const ids = vi.mocked(deps.send).mock.calls.map(([r]) => r.conversationId);
    expect(ids[2]).not.toBe(ids[0]);
  });

  it('closing or collapsing the panel keeps the conversation', async () => {
    const { chat, deps } = setup();
    chat.setOpen(true);
    await chat.send('one');
    chat.openWorkspace();
    chat.closeWorkspace();
    chat.setOpen(false);
    expect(chat.messages).toHaveLength(2);
    chat.setOpen(true);
    await chat.send('two');
    expect(chat.messages).toHaveLength(4);
    const ids = vi.mocked(deps.send).mock.calls.map(([r]) => r.conversationId);
    expect(ids[1]).toBe(ids[0]);
  });

  it('reset starts a new conversation', async () => {
    const { chat, deps } = setup();
    await chat.send('one');
    chat.reset();
    expect(chat.messages).toEqual([]);
    await chat.send('two');
    const ids = vi.mocked(deps.send).mock.calls.map(([r]) => r.conversationId);
    expect(ids[0]).not.toBe(ids[1]);
  });
  it('shows the service’s message, not its JSON body, when the model is unavailable', async () => {
    const body = JSON.stringify({
      errorType: 'model_unavailable',
      message: 'The AI model is currently unavailable. Please try again.',
      requestId: 'abc',
    });
    const { chat } = setup({
      send: vi.fn(async () => {
        throw { status: 503, body: { message: body } };
      }),
    });
    await chat.send('x');
    expect(chat.messages[1]).toMatchObject({
      text: 'The AI model is currently unavailable. Please try again.',
      failed: true,
    });
  });
});

describe('ChatSession screen races', () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.restoreAllMocks());

  const gate = () => {
    let open!: () => void;
    const wait = new Promise<void>((r) => (open = r));
    return { wait, open };
  };

  it('writes nothing and adds no reply when a reset lands during the lookup', async () => {
    const lookup = gate();
    const onapply = vi.fn();
    let screen = emptyScreen();
    const { chat } = setup({
      readScreen: () => screen,
      applyScreen: async (parts, stillWanted) => {
        await lookup.wait;
        if (stillWanted?.() ?? true) screen = { ...screen, ...parts };
      },
      send: vi.fn(async () => ({ response: 'ok', search: 'bmi' })),
    });
    chat.onapply = onapply;
    const sending = chat.send('find bmi');
    await vi.waitFor(() => expect(chat.pending).toBe(true));
    await Promise.resolve();
    chat.reset();
    lookup.open();
    await sending;
    expect(screen.search).toBe('');
    expect(onapply).not.toHaveBeenCalled();
    expect(chat.messages).toEqual([]);
  });

  it('puts back only the parts the reply changed, leaving the researcher’s other edits', async () => {
    let screen = emptyScreen();
    const { chat } = setup({
      readScreen: () => screen,
      applyScreen: async (parts) => {
        // the researcher picks a facet while the reply is being applied
        screen = { ...screen, ...parts, facets: [{ category: 'study', name: 'A' }] };
      },
      send: vi.fn(async () => ({ response: 'ok', search: 'bmi' })),
    });
    await chat.send('find bmi');
    const reply = chat.messages[1];
    await chat.undo(reply.id);
    expect(screen.search).toBe('');
    expect(screen.facets).toEqual([{ category: 'study', name: 'A' }]);
    await chat.redo(reply.id);
    expect(screen.search).toBe('bmi');
    expect(screen.facets).toEqual([{ category: 'study', name: 'A' }]);
  });

  it('leaves the screen and the reply alone when the screen moves on during an undo', async () => {
    let screen = emptyScreen();
    const lookup = gate();
    let slow = false;
    const { chat } = setup({
      readScreen: () => screen,
      applyScreen: async (parts, stillWanted) => {
        if (slow) await lookup.wait;
        if (stillWanted?.() ?? true) screen = { ...screen, ...parts };
      },
      send: vi.fn(async () => ({ response: 'ok', search: 'bmi' })),
    });
    await chat.send('find bmi');
    const reply = chat.messages[1];
    slow = true;
    const undoing = chat.undo(reply.id);
    screen = { ...screen, search: 'bmi age' };
    lookup.open();
    await undoing;
    expect(screen.search).toBe('bmi age');
    expect(reply.undone).toBeFalsy();
    expect(reply.applyFailed).toBeFalsy();
  });

  const hangUntilAborted = (_: unknown, signal: AbortSignal) =>
    new Promise<ChatResponse>((_resolve, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason)),
    );

  it('sends an identical message again under the stopped turn’s requestId, as the same turn', async () => {
    const send = vi
      .fn()
      .mockImplementationOnce(hangUntilAborted)
      .mockResolvedValue({ response: 'ok' });
    const { chat } = setup({ send });
    const first = chat.send('find bmi');
    await vi.waitFor(() => expect(chat.pending).toBe(true));
    chat.stop();
    await first;
    await chat.send('find bmi');
    const [a, b] = send.mock.calls.map(([request]) => request.requestId);
    expect(b).toBe(a);
    expect(chat.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  });

  it('uses a new requestId when the message or the screen changed after Stop', async () => {
    const send = vi
      .fn()
      .mockImplementationOnce(hangUntilAborted)
      .mockResolvedValue({ response: 'ok' });
    const { chat } = setup({ send });
    const first = chat.send('find bmi');
    await vi.waitFor(() => expect(chat.pending).toBe(true));
    chat.stop();
    await first;
    await chat.send('find age');
    const [a, b] = send.mock.calls.map(([request]) => request.requestId);
    expect(b).not.toBe(a);
  });

  it('writes nothing and flags the reply when the researcher edits the replaced part during the lookup', async () => {
    const lookup = gate();
    let screen = emptyScreen();
    const onapply = vi.fn();
    const { chat } = setup({
      readScreen: () => screen,
      applyScreen: async (parts, stillWanted) => {
        await lookup.wait;
        if (stillWanted?.() ?? true) screen = { ...screen, ...parts };
      },
      send: vi.fn(async () => ({ response: 'ok', search: 'bmi' })),
    });
    chat.onapply = onapply;
    const sending = chat.send('find bmi');
    await vi.waitFor(() => expect(chat.pending).toBe(true));
    await Promise.resolve();
    screen = { ...screen, search: 'mine' };
    lookup.open();
    await sending;
    expect(screen.search).toBe('mine');
    expect(onapply).not.toHaveBeenCalled();
    const reply = chat.messages.at(-1);
    expect(reply).toMatchObject({ role: 'assistant', text: 'ok', applyFailed: true });
    expect(reply?.changed).toBeUndefined();
  });

  it('treats an explicit null search as unchanged', async () => {
    const { chat, deps } = setup({
      send: vi.fn(async () => ({ response: 'ok', search: null }) as unknown as ChatResponse),
    });
    await chat.send('hi');
    expect(deps.applyScreen).not.toHaveBeenCalled();
    expect(chat.messages.at(-1)).toMatchObject({ text: 'ok' });
  });

  it('offers no undo when the apply failed before anything was set', async () => {
    let screen = emptyScreen();
    const { chat } = setup({
      readScreen: () => screen,
      applyScreen: vi.fn(async () => {
        // the researcher types during the lookup, then it fails
        screen = { ...screen, search: 'mine' };
        throw new Error('lookup failed');
      }),
      send: vi.fn(async () => ({ response: 'ok', search: 'bmi' })),
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await chat.send('find bmi');
    expect(chat.messages[1]).toMatchObject({ applyFailed: true });
    expect(chat.messages[1].before).toBeUndefined();
    expect(chat.undoState(chat.messages[1].id)).toBe('locked');
  });

  it('keeps undo for the parts set before a later write failed', async () => {
    let screen = emptyScreen();
    const { chat } = setup({
      readScreen: () => screen,
      applyScreen: vi.fn(async () => {
        screen = { ...screen, search: 'bmi' };
        throw Object.assign(new Error('facets failed'), { committed: ['search'] });
      }),
      send: vi.fn(async () => ({
        response: 'ok',
        search: 'bmi',
        facets: [{ category: 'a', name: 'b' }],
      })),
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await chat.send('go');
    const reply = chat.messages[1];
    expect(reply).toMatchObject({ applyFailed: true, changed: ['search'] });
    expect(chat.undoState(reply.id)).toBe('undo');
  });

  it('ends recovery at its deadline even when a poll never returns', async () => {
    const { chat } = setup({
      send: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
      fetchResult: vi.fn(
        (_id: string, signal: AbortSignal) =>
          new Promise<never>((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason)),
          ),
      ),
      patienceMs: 20,
      pollMs: 1,
      maxPolls: 3,
    });
    await chat.send('x');
    expect(chat.messages[1]).toMatchObject({ failed: true, text: TIMEOUT_ERROR });
    expect(chat.pending).toBe(false);
  });
});

describe('ChatSession persistence', () => {
  const fakeStore = (initial: SavedChat | null = null) => {
    let saved = initial;
    return {
      load: vi.fn(() => saved),
      save: vi.fn((chat: SavedChat) => {
        saved = chat;
      }),
      clear: vi.fn(() => {
        saved = null;
      }),
      current: () => saved,
    };
  };

  it('saves the thread and conversation id after each turn', async () => {
    const store = fakeStore();
    const { chat } = setup({ store });
    await chat.send('hello');
    expect(store.current()).toMatchObject({
      conversationId: 'id-2',
      open: false,
      messages: [
        { role: 'user', text: 'hello' },
        { role: 'assistant', text: '' },
      ],
    });
  });

  it('never writes the assistant’s prose to the store, only the screen state it set', async () => {
    const store = fakeStore();
    const { chat } = setup({
      store,
      send: vi.fn(async () => ({
        response: 'patient 123 has BMI 31',
        notice: 'patient 456 notice',
        search: 'bmi',
      })),
    });
    await chat.send('q');
    const saved = JSON.stringify(store.current());
    expect(saved).not.toContain('patient');
    expect(store.current()?.messages[1]).toMatchObject({ text: '', changed: ['search'] });
    expect(store.current()?.messages[1]).not.toHaveProperty('notice');
  });

  it('saves a failed turn’s message only when it is one of ours', async () => {
    const store = fakeStore();
    const { chat } = setup({
      store,
      send: vi.fn(async () => {
        throw { status: 500, body: { message: 'row for patient 123 failed' } };
      }),
    });
    await chat.send('q');
    expect(chat.messages[1].text).toBe('row for patient 123 failed');
    expect(store.current()?.messages[1]).toMatchObject({ failed: true, text: FALLBACK_ERROR });
  });

  it('brings a reply’s notice back with its text after a refresh', async () => {
    const store = fakeStore();
    await setup({ store }).chat.send('one');
    const second = setup({
      store,
      fetchResult: vi.fn(async () => ({ response: 'hello', notice: 'n' })),
    });
    await second.chat.restore();
    expect(second.chat.messages[1]).toMatchObject({ text: 'hello', notice: 'n' });
  });

  it('saves the user message before the reply arrives', async () => {
    const store = fakeStore();
    const { chat } = setup({ store, send: vi.fn(() => new Promise<ChatResponse>(() => {})) });
    void chat.send('slow');
    expect(store.current()?.messages).toMatchObject([{ role: 'user', text: 'slow' }]);
  });

  it('restores the thread, the open state and the same conversation after a refresh', async () => {
    const store = fakeStore();
    const first = setup({ store });
    first.chat.setOpen(true);
    await first.chat.send('one');

    const second = setup({ store, fetchResult: vi.fn(async () => ({ response: 'hello' })) });
    await second.chat.restore();
    expect(second.deps.fetchResult).toHaveBeenCalledWith(
      'id-1',
      expect.any(AbortSignal),
      undefined,
    );
    expect(second.chat.open).toBe(true);
    expect(second.chat.messages.map((m) => m.text)).toEqual(['one', 'hello']);

    await second.chat.send('two');
    const sent = vi.mocked(second.deps.send).mock.calls[0][0];
    expect(sent.conversationId).toBe('id-2');
  });

  it('keeps undo available across a refresh', async () => {
    const store = fakeStore();
    const first = setup({ store, send: vi.fn(async () => ({ response: 'ok', search: 'bmi' })) });
    await first.chat.send('bmi');

    const second = setup({
      store,
      readScreen: () => ({ ...emptyScreen(), search: 'bmi' }),
      fetchResult: vi.fn(async () => ({ response: 'ok' })),
    });
    await second.chat.restore();
    expect(second.chat.undoState(second.chat.messages[1].id)).toBe('undo');
  });

  it('fetches the reply to a turn that was still running at the refresh', async () => {
    const store = fakeStore({
      conversationId: 'c',
      open: true,
      savedAt: Date.now(),
      messages: [{ id: 'r1', role: 'user', text: 'pending question' }],
    });
    const { chat, deps } = setup({
      store,
      fetchResult: vi.fn(async () => ({ response: 'finished while away' })),
    });
    await chat.restore();
    expect(deps.fetchResult).toHaveBeenCalledWith(
      'r1',
      expect.any(AbortSignal),
      expect.any(Function),
    );
    expect(deps.send).not.toHaveBeenCalled();
    expect(chat.messages.at(-1)).toMatchObject({ role: 'assistant', text: 'finished while away' });
  });

  it('shows a reply the service no longer has as unavailable, without its undo', async () => {
    const store = fakeStore();
    const first = setup({ store, send: vi.fn(async () => ({ response: 'ok', search: 'bmi' })) });
    await first.chat.send('one');

    const second = setup({
      store,
      readScreen: () => ({ ...emptyScreen(), search: 'bmi' }),
      fetchResult: vi.fn(async () => {
        throw { status: 404 };
      }),
    });
    await second.chat.restore();
    expect(second.chat.messages.map((m) => m.text)).toEqual(['one', REPLY_UNAVAILABLE]);
    expect(second.chat.messages[1].failed).toBe(true);
    expect(second.chat.undoState(second.chat.messages[1].id)).toBe('locked');
    expect(second.chat.pending).toBe(false);
  });

  it('does not save a reply as failed when it could not be fetched, so a refresh tries again', async () => {
    const store = fakeStore();
    const first = setup({ store });
    await first.chat.send('one');

    const offline = setup({
      store,
      fetchResult: vi.fn(async () => {
        throw { status: 503 };
      }),
    });
    await offline.chat.restore();
    expect(offline.chat.messages[1].text).toBe(REPLY_NOT_LOADED);
    await offline.chat.send('two');
    expect(store.current()?.messages[1]).toMatchObject({ text: '' });
    expect(store.current()?.messages[1].failed).toBeUndefined();

    const back = setup({ store, fetchResult: vi.fn(async () => ({ response: 'hello' })) });
    await back.chat.restore();
    expect(back.chat.messages[1].text).toBe('hello');
  });

  it('leaves a stopped refresh without its recovery, and the reply to be fetched next time', async () => {
    const store = fakeStore({
      conversationId: 'c',
      open: true,
      savedAt: Date.now(),
      messages: [
        { id: 'r1', role: 'user', text: 'q1' },
        { id: 'r1', role: 'assistant', text: '' },
        { id: 'r2', role: 'user', text: 'q2' },
      ],
    });
    const { chat, deps } = setup({
      store,
      fetchResult: vi.fn(
        (_id: string, signal: AbortSignal) =>
          new Promise<ChatResponse | undefined>((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason)),
          ),
      ),
    });
    const restoring = chat.restore();
    chat.stop();
    await restoring;
    expect(deps.fetchResult).toHaveBeenCalledTimes(1);
    expect(chat.pending).toBe(false);
    expect(chat.messages[1].text).toBe(REPLY_NOT_LOADED);
    expect(chat.messages[2].stopped).toBe(true);
    expect(store.current()?.messages[2].stopped).toBe(true);
  });

  it('clears what an older save kept as soon as it is restored', async () => {
    const store = fakeStore({
      conversationId: 'c',
      open: true,
      savedAt: Date.now(),
      messages: [
        { id: 'r1', role: 'user', text: 'q' },
        { id: 'r1', role: 'assistant', text: 'old reply', notice: 'old notice' },
        { id: 'r2', role: 'user', text: 'q2' },
        { id: 'r2', role: 'assistant', text: 'patient 9 failed', failed: true },
      ],
    });
    const { chat } = setup({ store, fetchResult: vi.fn(async () => ({ response: 'new' })) });
    await chat.restore();
    expect(chat.messages[1]).toMatchObject({ text: 'new' });
    expect(chat.messages[1]).not.toHaveProperty('notice');
    const saved = JSON.stringify(store.current());
    expect(saved).not.toContain('old');
    expect(saved).not.toContain('patient');
  });

  it('clears an unavailable reply’s old undo from a save and keeps the save’s age', async () => {
    const savedAt = Date.now() - 50 * 60 * 1000;
    const store = fakeStore({
      conversationId: 'c',
      open: true,
      savedAt,
      messages: [
        { id: 'r1', role: 'user', text: 'q' },
        {
          id: 'r1',
          role: 'assistant',
          text: REPLY_UNAVAILABLE,
          failed: true,
          changed: ['search'],
          before: emptyScreen(),
          after: { ...emptyScreen(), search: 'bmi' },
        },
      ],
    });
    const { chat } = setup({ store });
    await chat.restore();
    expect(chat.messages[1]).not.toHaveProperty('before');
    expect(chat.messages[1]).not.toHaveProperty('changed');
    expect(store.current()?.savedAt).toBe(savedAt);
  });

  describe('refill', () => {
    const savedThread = (savedAt = Date.now()): SavedChat => ({
      conversationId: 'c',
      open: true,
      savedAt,
      messages: [
        { id: 'r1', role: 'user', text: 'q' },
        { id: 'r1', role: 'assistant', text: '' },
      ],
    });

    it('tries a transient failure once more', async () => {
      const fetchResult = vi
        .fn()
        .mockRejectedValueOnce({ status: 503 })
        .mockResolvedValue({ response: 'hello' });
      const { chat } = setup({ store: fakeStore(savedThread()), fetchResult });
      await chat.restore();
      expect(fetchResult).toHaveBeenCalledTimes(2);
      expect(chat.messages[1]).toMatchObject({ text: 'hello' });
    });

    it('does not retry a 404, and gives up after one retry', async () => {
      const gone = vi.fn().mockRejectedValue({ status: 404 });
      await setup({ store: fakeStore(savedThread()), fetchResult: gone }).chat.restore();
      expect(gone).toHaveBeenCalledTimes(1);

      const down = vi.fn().mockRejectedValue({ status: 503 });
      const { chat } = setup({ store: fakeStore(savedThread()), fetchResult: down });
      await chat.restore();
      expect(down).toHaveBeenCalledTimes(2);
      expect(chat.messages[1]).toMatchObject({ text: REPLY_NOT_LOADED, unloaded: true });
    });

    it('does not wait forever on a fetch that never answers', async () => {
      const hung = vi.fn(
        (_id: string, signal: AbortSignal) =>
          new Promise<ChatResponse | undefined>((_, reject) =>
            signal.addEventListener('abort', () => reject(signal.reason)),
          ),
      );
      const { chat } = setup({ store: fakeStore(savedThread()), fetchResult: hung, patienceMs: 5 });
      await chat.restore();
      expect(hung).toHaveBeenCalledTimes(2);
      expect(chat.pending).toBe(false);
      expect(chat.messages[1]).toMatchObject({ text: REPLY_NOT_LOADED, unloaded: true });
    });

    it('keeps the save’s age when the panel is toggled during a refresh', async () => {
      const savedAt = Date.now() - 55 * 60 * 1000;
      const store = fakeStore(savedThread(savedAt));
      let release: (r: ChatResponse) => void = () => {};
      const { chat } = setup({
        store,
        fetchResult: vi.fn(() => new Promise<ChatResponse>((resolve) => (release = resolve))),
      });
      const restoring = chat.restore();
      chat.setOpen(false);
      expect(store.current()?.savedAt).toBe(savedAt);
      release({ response: 'hello' });
      await restoring;
      expect(store.current()?.savedAt).toBe(savedAt);
    });
  });

  it('keeps a restored reply out of view until it has text, and shows one with an empty response', async () => {
    const store = fakeStore({
      conversationId: 'c',
      open: true,
      savedAt: Date.now(),
      messages: [
        { id: 'r1', role: 'user', text: 'q' },
        { id: 'r1', role: 'assistant', text: '' },
      ],
    });
    let release: (r: ChatResponse) => void = () => {};
    const { chat } = setup({
      store,
      fetchResult: vi.fn(() => new Promise<ChatResponse>((resolve) => (release = resolve))),
    });
    const restoring = chat.restore();
    expect(chat.messages[1].loading).toBe(true);
    release({ response: '', notice: 'n' });
    await restoring;
    expect(chat.messages[1].loading).toBeUndefined();
    expect(chat.messages[1]).toMatchObject({ text: '', notice: 'n' });
    expect(store.current()?.messages[1]).not.toHaveProperty('loading');
  });

  it('does not renew the save’s age on undo', async () => {
    const savedAt = Date.now() - 55 * 60 * 1000;
    const first = setup({
      store: fakeStore(),
      send: vi.fn(async () => ({ response: 'ok', search: 'bmi' })),
    });
    await first.chat.send('bmi');
    const store = fakeStore({
      ...(first.deps.store?.load() as SavedChat),
      savedAt,
    });
    const second = setup({
      store,
      readScreen: () => ({ ...emptyScreen(), search: 'bmi' }),
      fetchResult: vi.fn(async () => ({ response: 'ok' })),
    });
    await second.chat.restore();
    await second.chat.undo(second.chat.messages[1].id);
    expect(second.chat.messages[1].undone).toBe(true);
    expect(store.current()?.savedAt).toBe(savedAt);
  });

  it('shows a reply that could not be fetched as an error and never saves that', async () => {
    const store = fakeStore();
    await setup({ store }).chat.send('one');
    const offline = setup({
      store,
      fetchResult: vi.fn(async () => {
        throw { status: 503 };
      }),
    });
    await offline.chat.restore();
    expect(offline.chat.messages[1]).toMatchObject({ text: REPLY_NOT_LOADED, unloaded: true });
    expect(store.current()?.messages[1]).not.toHaveProperty('unloaded');
  });

  it('drops every trace of a reply the service no longer has', async () => {
    const store = fakeStore({
      conversationId: 'c',
      open: true,
      savedAt: Date.now(),
      messages: [
        { id: 'r1', role: 'user', text: 'q' },
        { id: 'r1', role: 'assistant', text: '', applyFailed: true, undone: false, notice: 'n' },
      ],
    });
    const { chat } = setup({
      store,
      fetchResult: vi.fn(async () => {
        throw { status: 404 };
      }),
    });
    await chat.restore();
    expect(chat.messages[1]).toEqual({
      id: 'r1',
      role: 'assistant',
      text: REPLY_UNAVAILABLE,
      failed: true,
    });
  });

  it('keeps our own error texts as they are', async () => {
    const store = fakeStore();
    const { chat } = setup({
      store,
      send: vi.fn(async () => {
        throw { status: 500 };
      }),
    });
    await chat.send('q');
    expect(store.current()?.messages[1]).toMatchObject({ failed: true, text: FALLBACK_ERROR });

    const stored = fakeStore({
      conversationId: 'c',
      open: true,
      savedAt: Date.now(),
      messages: [
        { id: 'r1', role: 'user', text: 'q' },
        { id: 'r1', role: 'assistant', text: TIMEOUT_ERROR, failed: true },
      ],
    });
    const second = setup({ store: stored });
    await second.chat.restore();
    second.chat.setOpen(true);
    expect(stored.current()?.messages[1].text).toBe(TIMEOUT_ERROR);
  });

  it('says so when the stored reply is gone', async () => {
    const store = fakeStore({
      conversationId: 'c',
      open: true,
      savedAt: Date.now(),
      messages: [{ id: 'r1', role: 'user', text: 'q' }],
    });
    const { chat } = setup({
      store,
      fetchResult: vi.fn(async () => {
        throw {
          status: 404,
          body: { message: '{"message":"No reply is stored for this message. Send it again."}' },
        };
      }),
    });
    await chat.restore();
    expect(chat.messages.at(-1)).toMatchObject({
      failed: true,
      text: 'No reply is stored for this message. Send it again.',
    });
  });

  it('does not bring back a turn the researcher stopped', async () => {
    const store = fakeStore();
    const first = setup({
      store,
      send: vi.fn((_request, signal: AbortSignal) => {
        return new Promise<ChatResponse>((_, reject) =>
          signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
        );
      }),
    });
    const sent = first.chat.send('slow');
    first.chat.stop();
    await sent;

    const second = setup({ store });
    await second.chat.restore();
    expect(second.deps.fetchResult).not.toHaveBeenCalled();
    expect(second.chat.messages).toHaveLength(1);
  });

  it('reset clears the saved thread but keeps the chat open', async () => {
    const store = fakeStore();
    const { chat } = setup({ store });
    chat.setOpen(true);
    await chat.send('one');
    chat.reset();
    expect(store.current()).toMatchObject({ open: true, messages: [], conversationId: null });
  });

  it('forgets everything once the chat is closed and empty', async () => {
    const store = fakeStore();
    const { chat } = setup({ store });
    chat.setOpen(true);
    chat.setOpen(false);
    expect(store.clear).toHaveBeenCalled();
    expect(store.current()).toBeNull();
  });

  it('keeps the save’s age through a turn that never reached the service', async () => {
    const store = fakeStore();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const { chat, deps } = setup({ store });
    await chat.send('one');
    expect(store.current()?.savedAt).toBe(1_000);

    now.mockReturnValue(5_000);
    vi.mocked(deps.send).mockRejectedValue(new TypeError('Failed to fetch'));
    await chat.send('two');
    expect(chat.messages.at(-1)).toMatchObject({ failed: true });
    expect(store.current()?.savedAt).toBe(1_000);

    now.mockReturnValue(9_000);
    vi.mocked(deps.send).mockResolvedValue({ response: 'back' });
    await chat.send('three');
    expect(store.current()?.savedAt).toBe(9_000);
  });

  it('does nothing when nothing was saved', async () => {
    const { chat } = setup({ store: fakeStore() });
    await chat.restore();
    expect(chat.messages).toEqual([]);
  });
});

describe('ChatSession recovery never runs a turn twice', () => {
  beforeEach(() => vi.useRealTimers());
  afterEach(() => vi.useRealTimers());

  const dropped = () =>
    vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

  it('keeps polling one requestId while the turn runs (GET 202) and sends it once', async () => {
    const fetchResult = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ response: 'done', search: 'bmi' });
    const { chat, deps } = setup({ send: dropped(), fetchResult, maxPolls: 5 });
    await chat.send('hello');

    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(fetchResult).toHaveBeenCalledTimes(3);
    const ids = new Set(fetchResult.mock.calls.map(([id]) => id));
    expect([...ids]).toEqual([vi.mocked(deps.send).mock.calls[0][0].requestId]);
    expect(deps.applyScreen).toHaveBeenCalledTimes(1);
    expect(chat.messages.filter((m) => m.role === 'assistant')).toHaveLength(1);
  });

  it('after a 409 on the POST, only polls for the stored reply', async () => {
    const { chat, deps } = setup({
      send: vi.fn(async () => {
        throw { status: 409, body: { message: 'in progress' } };
      }),
      fetchResult: vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue({ response: 'ok' }),
    });
    await chat.send('x');
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(chat.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
  });

  it('does not re-send after the polling budget runs out', async () => {
    const { chat, deps } = setup({ send: dropped(), maxPolls: 3 });
    await chat.send('x');
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(deps.fetchResult).toHaveBeenCalledTimes(3);
    expect(chat.messages[1]).toMatchObject({ failed: true, text: TIMEOUT_ERROR });
  });

  it('keeps polling through transient poll failures and stops on a final one', async () => {
    const transient = setup({
      send: dropped(),
      fetchResult: vi
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockRejectedValueOnce({ status: 503 })
        .mockResolvedValueOnce({ response: 'found' }),
    });
    await transient.chat.send('x');
    expect(transient.chat.messages[1].text).toBe('found');
    expect(transient.deps.send).toHaveBeenCalledTimes(1);

    const final = setup({
      send: dropped(),
      fetchResult: vi.fn().mockRejectedValue({ status: 404, body: { message: 'gone' } }),
    });
    await final.chat.send('x');
    expect(final.deps.fetchResult).toHaveBeenCalledTimes(1);
    expect(final.chat.messages[1]).toMatchObject({ failed: true, text: 'gone' });
  });

  it('ignores a new message while the stored reply is awaited', async () => {
    let found!: (r: ChatResponse) => void;
    const { chat, deps } = setup({
      send: dropped(),
      fetchResult: vi.fn(() => new Promise<ChatResponse>((r) => (found = r))),
    });
    const first = chat.send('one');
    await vi.waitFor(() => expect(chat.recovering).toBe(true));
    await vi.waitFor(() => expect(deps.fetchResult).toHaveBeenCalled());
    await chat.send('two');
    expect(chat.messages).toHaveLength(1);
    expect(deps.send).toHaveBeenCalledTimes(1);

    found({ response: 'answer' });
    await first;
    expect(chat.messages.map((m) => m.text)).toEqual(['one', 'answer']);
  });

  it('does not double up when the patience window passes and the late POST also fails', async () => {
    vi.useFakeTimers();
    const { chat, deps } = setup({
      patienceMs: 100,
      send: vi.fn(
        (_request, signal: AbortSignal) =>
          new Promise<ChatResponse>((_, reject) =>
            signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
          ),
      ),
      fetchResult: vi.fn().mockResolvedValueOnce(undefined).mockResolvedValue({ response: 'late' }),
    });
    const sent = chat.send('slow');
    await vi.advanceTimersByTimeAsync(1000);
    await sent;
    expect(deps.send).toHaveBeenCalledTimes(1);
    expect(chat.messages.map((m) => m.text)).toEqual(['slow', 'late']);
  });

  describe('after a refresh', () => {
    const stored = (): SavedChat => ({
      conversationId: 'c',
      open: true,
      savedAt: Date.now(),
      messages: [{ id: 'r1', role: 'user', text: 'q' }],
    });
    const store = () => {
      let saved: SavedChat | null = stored();
      return {
        load: vi.fn(() => saved),
        save: vi.fn((c: SavedChat) => (saved = c)),
        clear: vi.fn(() => (saved = null)),
      };
    };

    it('recovers a running turn once even if restore is called twice', async () => {
      let found!: (r: ChatResponse) => void;
      const { chat, deps } = setup({
        store: store(),
        fetchResult: vi.fn(() => new Promise<ChatResponse>((r) => (found = r))),
      });
      const a = chat.restore();
      const b = chat.restore();
      await vi.waitFor(() => expect(deps.fetchResult).toHaveBeenCalledTimes(1));
      found({ response: 'ok' });
      await Promise.all([a, b]);

      expect(deps.send).not.toHaveBeenCalled();
      expect(deps.fetchResult).toHaveBeenCalledTimes(1);
      expect(chat.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    });

    it('does not recover again once the reply is in, and never re-sends', async () => {
      const s = store();
      const first = setup({ store: s, fetchResult: vi.fn(async () => ({ response: 'ok' })) });
      await first.chat.restore();

      // Only the saved reply's text is fetched back; the turn is not run again.
      const second = setup({ store: s, fetchResult: vi.fn(async () => ({ response: 'ok' })) });
      await second.chat.restore();
      expect(second.deps.fetchResult).toHaveBeenCalledTimes(1);
      expect(second.deps.send).not.toHaveBeenCalled();
      expect(second.chat.messages.map((m) => m.text)).toEqual([expect.any(String), 'ok']);
    });

    it('does not recover a failed turn after a timeout', async () => {
      const s = store();
      const first = setup({ store: s, maxPolls: 1 });
      await first.chat.restore();
      expect(first.chat.messages[1]).toMatchObject({ failed: true });

      const second = setup({ store: s });
      await second.chat.restore();
      expect(second.deps.fetchResult).not.toHaveBeenCalled();
    });
  });
});

describe('workbench replies', () => {
  const withCells = (response: string) => ({ response, cells: [cell] });
  const fakeStore = (initial: SavedChat | null = null) => {
    let saved = initial;
    return {
      load: vi.fn(() => saved),
      save: vi.fn((chat: SavedChat) => {
        saved = chat;
      }),
      clear: vi.fn(() => {
        saved = null;
      }),
    };
  };

  const cell = {
    cellId: 'c1',
    language: 'python' as const,
    code: 'print(1)',
    outcome: 'SUCCEEDED' as const,
    viewRef: 'view-1',
  };

  const workbenchSession = (reply: ChatResponse) => {
    let screen = {
      query: { select: [], phenotypicClause: null, genomicFilters: [] },
      facets: [],
      search: '',
    } as ScreenState;
    let id = 0;
    const saved: SavedChat[] = [];
    const deps: ChatDeps = {
      readScreen: () => screen,
      applyScreen: async (parts) => {
        screen = { ...screen, ...parts };
      },
      send: vi.fn(async () => reply),
      fetchResult: vi.fn(async () => reply),
      newId: () => `id-${++id}`,
      store: {
        load: () => saved.at(-1) ?? null,
        save: (c) => saved.push(structuredClone(c)),
        clear: () => {},
      },
    };
    return { chat: new ChatSession(deps), saved, deps };
  };

  it('keeps the cells and cohort loads on the reply', async () => {
    const { chat } = workbenchSession({
      response: 'Done.',
      cells: [cell],
      cohortLoads: [{ rows: 10, columns: 3 }],
    });
    await chat.send('analyse');
    const reply = chat.messages.find((m) => m.role === 'assistant');
    expect(reply?.cells).toEqual([cell]);
    expect(reply?.cohortLoads).toEqual([{ rows: 10, columns: 3 }]);
  });

  it('brings the cells and cohort loads back with the reply after a refresh', async () => {
    const store = fakeStore();
    await setup({ store }).chat.send('analyse');
    const second = setup({
      store,
      fetchResult: vi.fn(async () => ({
        response: 'Done.',
        cells: [cell],
        cohortLoads: [{ rows: 10, columns: 3 }],
      })),
    });
    await second.chat.restore();
    expect(second.chat.messages[1]).toMatchObject({
      text: 'Done.',
      cells: [cell],
      cohortLoads: [{ rows: 10, columns: 3 }],
    });
  });

  it('shows no cells after a refresh when the stored reply has none', async () => {
    const store = fakeStore();
    await setup({ store }).chat.send('hello');
    const second = setup({ store, fetchResult: vi.fn(async () => ({ response: 'Hi.' })) });
    await second.chat.restore();
    expect(second.chat.messages[1].cells).toBeUndefined();
    expect(second.chat.messages[1].cohortLoads).toBeUndefined();
  });

  it('knows its conversation id once a message has been sent', async () => {
    const { chat, deps } = workbenchSession(withCells('Done.'));
    expect(chat.conversationId).toBeNull();
    await chat.send('analyse');
    const sent = vi.mocked(deps.send).mock.calls[0][0];
    expect(chat.conversationId).toBeTruthy();
    expect(chat.conversationId).toBe(sent.conversationId);
  });

  it('has an open workbench session only while a reply with cells is not closed', async () => {
    const { chat } = workbenchSession(withCells('Done.'));
    expect(chat.workbenchOpen).toBe(false);
    await chat.send('analyse');
    expect(chat.workbenchOpen).toBe(true);
    expect(chat.workbenchClosed).toBe(false);

    chat.markWorkbenchClosed();
    expect(chat.workbenchOpen).toBe(false);
    expect(chat.workbenchClosed).toBe(true);
    expect(chat.messages.find((m) => m.role === 'assistant')?.sessionClosed).toBe(true);
  });

  it('opens a new session when the next turn runs code again', async () => {
    const { chat } = workbenchSession(withCells('Done.'));
    await chat.send('analyse');
    chat.markWorkbenchClosed();
    await chat.send('again');
    expect(chat.workbenchOpen).toBe(true);
    expect(chat.workbenchClosed).toBe(false);
    const [first, second] = chat.messages.filter((m) => m.role === 'assistant');
    expect(first.sessionClosed).toBe(true);
    expect(second.sessionClosed).toBeUndefined();
  });

  it('keeps a closed session closed after a refresh', async () => {
    const store = fakeStore();
    const first = setup({ store, send: vi.fn(async () => withCells('Done.')) });
    await first.chat.send('analyse');
    first.chat.markWorkbenchClosed();

    const second = setup({ store, fetchResult: vi.fn(async () => withCells('Done.')) });
    await second.chat.restore();
    expect(second.chat.workbenchClosed).toBe(true);
    expect(second.chat.workbenchOpen).toBe(false);
  });

  it('forgets the session state on reset', async () => {
    const { chat } = workbenchSession(withCells('Done.'));
    await chat.send('analyse');
    chat.reset();
    expect(chat.workbenchOpen).toBe(false);
    expect(chat.workbenchClosed).toBe(false);
    expect(chat.conversationId).toBeNull();
  });

  it('never saves the cells or cohort loads, which come back with the reply', async () => {
    const { chat, saved } = workbenchSession({
      response: 'Done.',
      cells: [cell],
      cohortLoads: [{ rows: 10, columns: 3 }],
    });
    await chat.send('analyse');
    const reply = saved.at(-1)?.messages.find((m) => m.role === 'assistant');
    expect(reply).toBeTruthy();
    expect(reply?.cells).toBeUndefined();
    expect(reply?.cohortLoads).toBeUndefined();
  });
});

describe('moving between Explore and Discover', () => {
  function setup() {
    let saved: SavedChat | null = null;
    let openAccess = false;
    const deps = {
      readScreen: () => ({
        query: { select: [], phenotypicClause: null, genomicFilters: [] },
        facets: [],
        search: '',
      }),
      openAccess: () => openAccess,
      applyScreen: async () => {},
      send: vi.fn(async () => ({ response: 'ok' }) as ChatResponse),
      fetchResult: async () => ({ response: 'ok' }) as ChatResponse,
      newId: (() => {
        let id = 0;
        return () => `page-${++id}`;
      })(),
      store: {
        load: () => saved,
        save: (chat: SavedChat) => void (saved = chat),
        clear: () => void (saved = null),
      },
    };
    return { deps, goDiscover: () => (openAccess = true) };
  }

  it('keeps the chat on the same kind of page', async () => {
    const { deps } = setup();
    const chat = new ChatSession(deps);
    await chat.send('how many?');

    chat.enterPage(false);

    expect(chat.messages).toHaveLength(2);
  });

  it('starts over on the other kind, so its counts cannot be repeated there', async () => {
    const { deps } = setup();
    const chat = new ChatSession(deps);
    chat.setOpen(true);
    await chat.send('how many?');

    chat.enterPage(true);

    expect(chat.messages).toEqual([]);
    expect(chat.conversationId).toBeNull();
    expect(chat.open).toBe(true);
  });

  it('starts over when the saved chat came from the other page and is not restored yet', async () => {
    const { deps } = setup();
    const before = new ChatSession(deps);
    before.setOpen(true);
    await before.send('how many?');

    const afterRefresh = new ChatSession(deps);
    afterRefresh.enterPage(true);
    await afterRefresh.restore();

    expect(afterRefresh.messages).toEqual([]);
    expect(afterRefresh.open).toBe(true);
  });

  it('remembers the page across a refresh', async () => {
    const { deps } = setup();
    await new ChatSession(deps).send('how many?');

    const afterRefresh = new ChatSession(deps);
    await afterRefresh.restore();
    afterRefresh.enterPage(false);

    expect(afterRefresh.messages).toHaveLength(2);
  });
});

describe('following a running turn', () => {
  const loading: TurnProgress = { cells: [], updates: [{ text: 'Loading the cohort' }] };
  const running: TurnProgress = {
    cells: [{ language: 'python', code: 'df.shape', status: 'running' }],
    updates: loading.updates,
  };
  type Step = TurnProgress | 'nothing' | { status: number };

  /** Each poll reports the next step; the last one repeats. The turn itself never finishes. */
  const polls = (...steps: Step[]) => {
    let next = 0;
    return vi.fn<ChatDeps['fetchResult']>(async (_id, _signal, onprogress) => {
      const step = steps[Math.min(next++, steps.length - 1)];
      if (step === 'nothing') return undefined;
      if ('status' in step) throw step;
      onprogress?.(step);
      return undefined;
    });
  };

  /** A request that is answered when the test says so, or fails when it is given up on. */
  const heldRequest = () => {
    let answer!: (r: ChatResponse) => void;
    const send = vi.fn<ChatDeps['send']>(
      (_request, signal) =>
        new Promise((resolve, reject) => {
          answer = resolve;
          signal.addEventListener('abort', () => reject(signal.reason));
        }),
    );
    return { send, answer: (text: string) => answer({ response: text }) };
  };

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('shows progress while the request is outstanding', async () => {
    const { send, answer } = heldRequest();
    const { chat, deps } = setup({
      send,
      fetchResult: polls(loading, running),
      pollMs: 2_000,
      followProgress: () => true,
    });
    const turn = chat.send('analyse');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(chat.progress).toEqual(loading);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(chat.progress).toEqual(running);
    expect(chat.recovering).toBe(false);

    answer('done');
    await turn;
    expect(chat.progress).toBeUndefined();
    expect(chat.messages.map((m) => m.text)).toEqual(['analyse', 'done']);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(deps.fetchResult).toHaveBeenCalledTimes(2);
  });

  it('ignores a 404 from an early poll', async () => {
    const { send, answer } = heldRequest();
    const { chat } = setup({
      send,
      fetchResult: polls({ status: 404 }, loading),
      pollMs: 2_000,
      followProgress: () => true,
    });
    const turn = chat.send('analyse');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(chat.pending).toBe(true);
    expect(chat.messages).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(chat.progress).toEqual(loading);
    answer('done');
    await turn;
    expect(chat.messages.at(-1)).toMatchObject({ role: 'assistant', text: 'done' });
  });

  it('keeps progress when the request gives up and recovery starts', async () => {
    const { chat, deps } = setup({
      send: heldRequest().send,
      fetchResult: polls(loading, 'nothing', 'nothing', running),
      pollMs: 2_000,
      patienceMs: 5_000,
      maxPolls: 10,
      followProgress: () => true,
    });
    const turn = chat.send('analyse');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(chat.recovering).toBe(true);
    expect(chat.progress).toEqual(loading);
    expect(deps.fetchResult).toHaveBeenCalledTimes(2);

    // Only the recovery polls now, so one interval is one request.
    await vi.advanceTimersByTimeAsync(2_000);
    expect(deps.fetchResult).toHaveBeenCalledTimes(3);
    expect(chat.progress).toEqual(loading);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(chat.progress).toEqual(running);

    vi.mocked(deps.fetchResult).mockResolvedValue({ response: 'late' });
    await vi.advanceTimersByTimeAsync(2_000);
    await turn;
    expect(chat.progress).toBeUndefined();
    expect(chat.messages.at(-1)?.text).toBe('late');
  });

  it('a new entry restarts the wait', async () => {
    // The patience is short, so the extra polls need a later deadline as well as a new count.
    const { chat, deps } = setup({
      send: vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
      fetchResult: polls('nothing', 'nothing', loading),
      pollMs: 1_000,
      patienceMs: 10,
      maxPolls: 3,
    });
    const turn = chat.send('analyse');
    await vi.advanceTimersByTimeAsync(5_500);
    expect(chat.pending).toBe(true);
    await vi.advanceTimersByTimeAsync(20_000);
    await turn;
    expect(deps.fetchResult).toHaveBeenCalledTimes(6);
    expect(chat.messages.at(-1)).toMatchObject({ failed: true, text: TIMEOUT_ERROR });
    expect(chat.progress).toBeUndefined();
  });

  it.each(['stop', 'reset'] as const)('%s clears progress and ends the polling', async (end) => {
    const { chat, deps } = setup({
      send: heldRequest().send,
      fetchResult: polls(running),
      pollMs: 2_000,
      followProgress: () => true,
    });
    const turn = chat.send('analyse');
    await vi.advanceTimersByTimeAsync(2_000);
    expect(chat.progress).toEqual(running);

    chat[end]();
    await turn;
    expect(chat.progress).toBeUndefined();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(chat.progress).toBeUndefined();
    expect(deps.fetchResult).toHaveBeenCalledTimes(1);
  });

  it('a late poll does not bring progress back', async () => {
    const { send, answer } = heldRequest();
    const { chat, deps } = setup({
      send,
      fetchResult: vi.fn(() => new Promise<undefined>(() => {})),
      pollMs: 2_000,
      followProgress: () => true,
    });
    const turn = chat.send('analyse');
    await vi.advanceTimersByTimeAsync(2_000);
    const report = vi.mocked(deps.fetchResult).mock.calls[0][2]!;
    answer('done');
    await turn;
    report(running);
    expect(chat.progress).toBeUndefined();

    const next = chat.send('and now?');
    report(running);
    expect(chat.progress).toBeUndefined();
    answer('done again');
    await next;
  });

  it('stops polling once a poll finds the reply, and still shows it once', async () => {
    const { send, answer } = heldRequest();
    const { chat, deps } = setup({
      send,
      fetchResult: vi.fn(async () => ({ response: 'done' })),
      pollMs: 2_000,
      followProgress: () => true,
    });
    const turn = chat.send('analyse');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(deps.fetchResult).toHaveBeenCalledTimes(1);
    answer('done');
    await turn;
    expect(chat.messages.map((m) => m.text)).toEqual(['analyse', 'done']);
  });

  it('does not poll when followProgress is off', async () => {
    const { send, answer } = heldRequest();
    const { chat, deps } = setup({ send, pollMs: 2_000, followProgress: () => false });
    const turn = chat.send('hello');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(deps.fetchResult).not.toHaveBeenCalled();
    answer('hi');
    await turn;
  });
});

describe('attaching a paper', () => {
  const pdf = (name = 'my-secret-paper.pdf', type = 'application/pdf') =>
    new File(['%PDF-1.7'], name, { type });
  const refusal = (status: number, errorType?: string, message?: string) =>
    Object.assign(new Error('http'), { status, body: { errorType, message } });

  function memoryStore() {
    let saved: SavedChat | null = null;
    return {
      load: () => saved,
      save: (chat: SavedChat) => void (saved = JSON.parse(JSON.stringify(chat))),
      clear: () => void (saved = null),
      current: () => saved,
    };
  }

  const withUpload = (over: Partial<ChatDeps> = {}) =>
    setup({ uploadPaper: vi.fn(async () => ({ paperId: 'p1', pages: 25 })), ...over });

  it('makes the conversation the first message then uses, and names the paper in it', async () => {
    const { chat, deps } = withUpload();
    await chat.attachPaper(pdf());

    expect(chat.paper).toEqual({ id: 'p1', name: 'my-secret-paper.pdf', pages: 25 });
    expect(chat.attaching).toBe(false);
    const conversationId = vi.mocked(deps.uploadPaper!).mock.calls[0][1];
    expect(conversationId).toBeTruthy();

    await chat.send('reproduce it');
    await chat.send('and then?');
    for (const [request] of vi.mocked(deps.send).mock.calls) {
      expect(request).toMatchObject({ conversationId, paperId: 'p1' });
    }
  });

  it('remembers that the assistant can look at the figures', async () => {
    const { chat } = withUpload({
      uploadPaper: vi.fn(async () => ({ paperId: 'p1', pages: 25, figuresReadable: true })),
    });
    await chat.attachPaper(pdf());
    expect(chat.paper).toMatchObject({ id: 'p1', figuresReadable: true });
  });

  it('sends no paperId without a paper', async () => {
    const { chat, deps } = withUpload();
    await chat.send('hi');
    expect(vi.mocked(deps.send).mock.calls[0][0]).not.toHaveProperty('paperId');
  });

  it('attaches mid-conversation, in the same conversation', async () => {
    const { chat, deps } = withUpload();
    await chat.send('hi');
    await chat.attachPaper(pdf());
    expect(vi.mocked(deps.uploadPaper!).mock.calls[0][1]).toBe(chat.conversationId);
    expect(vi.mocked(deps.send).mock.calls[0][0].conversationId).toBe(chat.conversationId);
  });

  it('refuses a file that is not a PDF, or is over 10 MB, without a request', async () => {
    const { chat, deps } = withUpload();
    await chat.attachPaper(pdf('notes.docx', 'application/msword'));
    expect(chat.paperError).toBe('Only PDF files are accepted.');

    const big = pdf();
    Object.defineProperty(big, 'size', { value: 10 * 1024 * 1024 + 1 });
    await chat.attachPaper(big);
    expect(chat.paperError).toBe('This PDF is over the 10 MB limit.');

    const limit = pdf();
    Object.defineProperty(limit, 'size', { value: 10 * 1024 * 1024 });
    expect(deps.uploadPaper).not.toHaveBeenCalled();
    await chat.attachPaper(limit);
    expect(chat.paperError).toBeUndefined();
    expect(chat.paper?.id).toBe('p1');
  });

  it('takes a .pdf the browser gives no type for', async () => {
    const { chat } = withUpload();
    await chat.attachPaper(pdf('paper.PDF', ''));
    expect(chat.paper?.name).toBe('paper.PDF');
  });

  it('shows the service’s message for a refusal, and another file can be attached', async () => {
    const uploadPaper = vi
      .fn()
      .mockRejectedValueOnce(
        refusal(422, 'paper_locked', 'This PDF is password-protected or locked.'),
      )
      .mockResolvedValueOnce({ paperId: 'p2', pages: 3 });
    const { chat } = withUpload({ uploadPaper });
    await chat.attachPaper(pdf());
    expect(chat.paperError).toBe('This PDF is password-protected or locked.');
    expect(chat.paper).toBeUndefined();

    await chat.attachPaper(pdf());
    expect(chat.paperError).toBeUndefined();
    expect(chat.paper?.id).toBe('p2');
  });

  it('shows the size message for a 413 from the gateway, and its own for the rest', async () => {
    const uploadPaper = vi
      .fn()
      .mockRejectedValueOnce(refusal(413, 'REQUEST_BODY_TOO_LARGE', 'Request body too large'))
      .mockRejectedValueOnce(refusal(413, 'paper_too_large', 'This PDF is over the 5 MB limit.'))
      .mockRejectedValueOnce(refusal(502, undefined, 'upstream connect error'))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { chat } = withUpload({ uploadPaper });
    const errors: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      await chat.attachPaper(pdf());
      errors.push(chat.paperError);
    }
    expect(errors).toEqual([
      'This PDF is over the 10 MB limit.',
      'This PDF is over the 5 MB limit.',
      PAPER_ERROR,
      PAPER_ERROR,
    ]);
  });

  it('starts from a new conversation after a lost answer, so a paper kept there is not in the way', async () => {
    const uploadPaper = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ paperId: 'p1', pages: 1 });
    const { chat } = withUpload({ uploadPaper });
    await chat.attachPaper(pdf());
    await chat.attachPaper(pdf());
    expect(uploadPaper.mock.calls[0][1]).not.toBe(uploadPaper.mock.calls[1][1]);
    expect(chat.conversationId).toBe(uploadPaper.mock.calls[1][1]);
  });

  it('refuses a second paper without a request', async () => {
    const { chat, deps } = withUpload();
    await chat.attachPaper(pdf());
    await chat.attachPaper(pdf('other.pdf'));
    expect(deps.uploadPaper).toHaveBeenCalledTimes(1);
    expect(chat.paper?.name).toBe('my-secret-paper.pdf');
    expect(chat.paperError).toBe(
      'This conversation already has a paper. Start a new conversation to use a different one.',
    );
  });

  it('does not attach during a turn, nor send while attaching', async () => {
    let finishTurn!: (r: ChatResponse) => void;
    let finishUpload!: (p: { paperId: string; pages: number }) => void;
    const { chat, deps } = withUpload({
      send: vi.fn(() => new Promise<ChatResponse>((r) => (finishTurn = r))),
      uploadPaper: vi.fn(
        () => new Promise<{ paperId: string; pages: number }>((r) => (finishUpload = r)),
      ),
    });
    const turn = chat.send('hi');
    await chat.attachPaper(pdf());
    expect(deps.uploadPaper).not.toHaveBeenCalled();
    finishTurn({ response: 'done' });
    await turn;

    const attach = chat.attachPaper(pdf());
    expect(chat.attaching).toBe(true);
    await chat.send('too early');
    expect(deps.send).toHaveBeenCalledTimes(1);
    finishUpload({ paperId: 'p1', pages: 1 });
    await attach;
    expect(chat.attaching).toBe(false);
  });

  it('comes back after a refresh, before any message, with the panel closed', async () => {
    const store = memoryStore();
    const { chat } = withUpload({ store });
    chat.setOpen(true);
    await chat.attachPaper(pdf());
    chat.setOpen(false);

    const { chat: again, deps } = withUpload({ store });
    await again.restore();
    expect(again.paper).toEqual({ id: 'p1', name: 'my-secret-paper.pdf', pages: 25 });
    await again.send('reproduce it');
    expect(vi.mocked(deps.send).mock.calls[0][0]).toMatchObject({
      conversationId: chat.conversationId,
      paperId: 'p1',
    });
  });

  it('never saves the updates, and fetches them back after a refresh', async () => {
    const store = memoryStore();
    const updates = [{ text: 'Loading 40 people.' }];
    const { chat } = withUpload({
      store,
      send: vi.fn(async () => ({ response: 'Done.', updates })),
    });
    await chat.send('reproduce it');
    expect(chat.messages[1].updates).toEqual(updates);
    expect(JSON.stringify(store.current())).not.toContain('Loading 40 people.');

    const { chat: again } = withUpload({
      store,
      fetchResult: vi.fn(async () => ({ response: 'Done.', updates })),
    });
    await again.restore();
    expect(again.messages[1].updates).toEqual(updates);
  });

  it('never saves that a reply stopped early, and learns it again after a refresh', async () => {
    const store = memoryStore();
    const { chat } = withUpload({
      store,
      send: vi.fn(async () => ({ response: 'Done.', unfinished: true })),
    });
    await chat.send('reproduce it');
    expect(chat.messages[1].unfinished).toBe(true);
    expect(JSON.stringify(store.current())).not.toContain('unfinished');

    const { chat: again } = withUpload({
      store,
      fetchResult: vi.fn(async () => ({ response: 'Done.', unfinished: true })),
    });
    await again.restore();
    expect(again.messages[1].unfinished).toBe(true);
  });

  it('knows from the last good reply whether a report can be had, never saves it, and learns it again', async () => {
    const store = memoryStore();
    const cells = [
      { cellId: 'c1', language: 'python' as const, code: 'x', outcome: 'SUCCEEDED' as const },
    ];
    const send = vi
      .fn()
      .mockResolvedValueOnce({ response: 'Done.', cells, report: 'available' })
      .mockResolvedValueOnce({ response: 'Written.', report: 'ready' })
      .mockRejectedValueOnce({ status: 500 })
      .mockResolvedValueOnce({ response: 'Odd.', report: 'maybe' });
    const { chat } = withUpload({ store, send });
    expect(chat.reportState).toBeUndefined();
    await chat.send('analyse');
    expect(chat.reportState).toBe('available');
    await chat.send('write it up');
    expect(chat.reportState).toBe('ready');
    expect(JSON.stringify(store.current())).not.toContain('"report"');

    const { chat: again } = withUpload({
      store,
      fetchResult: vi.fn(async () => ({ response: 'Done.', cells, report: 'ready' as const })),
    });
    await again.restore();
    expect(again.reportState).toBe('ready');

    await chat.send('fail');
    expect(chat.reportState).toBe('ready');
    await chat.send('odd');
    expect(chat.messages.at(-1)?.text).toBe('Odd.');
    expect(chat.reportState).toBeUndefined();
  });

  it('forgets a paper the service no longer has, says so, and takes another', async () => {
    const store = memoryStore();
    const send = vi
      .fn()
      .mockRejectedValueOnce(
        refusal(410, 'paper_gone', 'The paper is no longer available. Please attach it again.'),
      )
      .mockResolvedValue({ response: 'ok' });
    const { chat } = withUpload({ store, send });
    await chat.attachPaper(pdf());
    await chat.send('reproduce it');

    expect(chat.messages.at(-1)).toMatchObject({ failed: true, text: PAPER_GONE_ERROR });
    expect(chat.paper).toBeUndefined();
    expect(store.current()?.paper).toBeUndefined();
    expect(store.current()?.messages.at(-1)?.text).toBe(PAPER_GONE_ERROR);
    await chat.attachPaper(pdf());
    expect(chat.paper?.id).toBe('p1');
  });

  it('is cleared by a reset, and by closing the session', async () => {
    const store = memoryStore();
    const { chat } = withUpload({ store });
    await chat.attachPaper(pdf());
    chat.reset();
    expect(chat.paper).toBeUndefined();
    expect(store.current()).toBeNull();

    await chat.attachPaper(pdf());
    chat.markWorkbenchClosed();
    expect(chat.paper).toBeUndefined();
    expect(store.current()?.paper).toBeUndefined();
  });

  it('a paper that arrives after a reset is not attached to the new conversation', async () => {
    let finish!: (p: { paperId: string; pages: number }) => void;
    let signal: AbortSignal | undefined;
    const { chat } = withUpload({
      uploadPaper: vi.fn((_file, _id, s) => {
        signal = s;
        return new Promise<{ paperId: string; pages: number }>((r) => (finish = r));
      }),
    });
    const attach = chat.attachPaper(pdf());
    chat.reset();
    expect(chat.attaching).toBe(false);
    expect(signal?.aborted).toBe(true);
    finish({ paperId: 'p1', pages: 1 });
    await attach;
    expect(chat.paper).toBeUndefined();
    expect(chat.paperError).toBeUndefined();
  });

  it('starts over when the paper was attached on the other kind of page', async () => {
    const store = memoryStore();
    const { chat } = withUpload({ store, openAccess: () => false });
    await chat.attachPaper(pdf());
    chat.enterPage(true);
    expect(chat.paper).toBeUndefined();
  });

  it('logs an attach and a refusal without the file name', async () => {
    const log = vi.fn();
    const uploadPaper = vi
      .fn()
      .mockRejectedValueOnce(refusal(422, 'paper_locked', 'Locked.'))
      .mockResolvedValueOnce({ paperId: 'p1', pages: 25 });
    const { chat } = withUpload({ log, uploadPaper });
    await chat.attachPaper(pdf());
    await chat.attachPaper(pdf());
    expect(log.mock.calls.map(([action]) => action)).toEqual([
      'chat.paper.error',
      'chat.paper.attach',
    ]);
    expect(JSON.stringify(log.mock.calls)).not.toContain('my-secret-paper');
  });
});

describe('ChatSession workspace', () => {
  const table = '| a | b |\n| --- | --- |\n| 1 | 2 |';

  it('hiding the assistant leaves the workspace, so reopening shows the small panel', () => {
    const { chat } = setup();
    chat.setOpen(true);
    chat.openWorkspace();
    expect(chat.workspace).toBe(true);
    chat.setOpen(false);
    expect(chat.workspace).toBe(false);
  });

  it('notes new results until the workspace is opened', async () => {
    const { chat } = setup({ send: async () => ({ response: table }) });
    await chat.send('one');
    expect(chat.newResults).toBe('ready');
    chat.openWorkspace();
    expect(chat.newResults).toBeUndefined();
    await chat.send('two');
    chat.closeWorkspace();
    expect(chat.newResults).toBeUndefined();
  });

  it('keeps the note through a text reply, and drops it with the conversation', async () => {
    const replies = [table, 'Just words.'];
    const { chat } = setup({ send: async () => ({ response: replies.shift()! }) });
    await chat.send('one');
    await chat.send('two');
    expect(chat.newResults).toBe('ready');
    chat.reset();
    expect(chat.newResults).toBeUndefined();
  });

  it('notes nothing for a text reply', async () => {
    const { chat } = setup();
    await chat.send('one');
    expect(chat.newResults).toBeUndefined();
  });
});
