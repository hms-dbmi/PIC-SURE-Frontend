import { beforeEach, describe, expect, it, vi } from 'vitest';

const request = vi.fn();
vi.mock('#lib/api/client.ts', () => ({ request: (...args: unknown[]) => request(...args) }));

import {
  closeWorkbenchSession,
  downloadCode,
  fetchView,
  fetchWorkbenchResult,
  sendWorkbenchChat,
  uploadPaper,
} from './api.ts';

const chatRequest = { message: 'hi', conversationId: 'c', requestId: 'r' };
const cell = {
  cellId: 'c1',
  language: 'python',
  code: 'print(1)',
  outcome: 'SUCCEEDED',
  viewRef: 'view-1',
};

beforeEach(() => request.mockReset());

describe('sendWorkbenchChat', () => {
  it('posts to the workbench endpoint and keeps the cells and cohort loads', async () => {
    request.mockResolvedValue({
      response: 'Done.',
      cells: [cell, { ...cell, cellId: 'c2', viewRef: undefined, change: { kind: 'dropped' } }],
      cohortLoads: [{ rows: 120, columns: 4 }],
    });
    const reply = await sendWorkbenchChat(chatRequest);
    expect(request.mock.calls[0][0]).toBe('picsure/ai/workbench/chat');
    expect(request.mock.calls[0][1]).toMatchObject({ method: 'POST', body: chatRequest });
    expect(reply.cells).toHaveLength(2);
    expect(reply.cohortLoads).toEqual([{ rows: 120, columns: 4 }]);
  });

  it('refuses a reply whose cells are malformed', async () => {
    request.mockResolvedValue({ response: 'x', cells: [{ ...cell, outcome: 'WEIRD' }] });
    await expect(sendWorkbenchChat(chatRequest)).rejects.toThrow('Unexpected chat response');
    request.mockResolvedValue({ response: 'x', cells: [{ ...cell, language: 'ruby' }] });
    await expect(sendWorkbenchChat(chatRequest)).rejects.toThrow('Unexpected chat response');
    request.mockResolvedValue({ response: 'x', cells: [{ ...cell, change: { kind: 'moved' } }] });
    await expect(sendWorkbenchChat(chatRequest)).rejects.toThrow('Unexpected chat response');
  });
});

describe('the updates of a reply', () => {
  it('keeps them, and refuses a reply whose updates are malformed', async () => {
    request.mockResolvedValue({ response: 'Done.', updates: [{ text: 'Loading.' }] });
    expect((await sendWorkbenchChat(chatRequest)).updates).toEqual([{ text: 'Loading.' }]);
    request.mockResolvedValue({ response: 'Done.', updates: [{ text: 5 }] });
    await expect(sendWorkbenchChat(chatRequest)).rejects.toThrow('Unexpected chat response');
  });
});

describe('uploadPaper', () => {
  const file = new File(['%PDF-1.7'], 'secret-name.pdf', { type: 'application/pdf' });

  it('posts the file itself with the conversation, and never its name', async () => {
    request.mockResolvedValue({ paperId: 'p1', pages: 25 });
    expect(await uploadPaper(file, 'c 1')).toEqual({ paperId: 'p1', pages: 25 });
    request.mockResolvedValue({ paperId: 'p1', pages: 25, figuresReadable: false });
    expect(await uploadPaper(file, 'c 1')).toEqual({ paperId: 'p1', pages: 25 });
    request.mockResolvedValue({ paperId: 'p1', pages: 25, figuresReadable: true });
    expect(await uploadPaper(file, 'c 1')).toEqual({
      paperId: 'p1',
      pages: 25,
      figuresReadable: true,
    });
    const [path, options] = request.mock.calls[0];
    expect(path).toBe('picsure/ai/workbench/paper');
    expect(options).toMatchObject({
      method: 'POST',
      query: { conversationId: 'c 1' },
      headers: { 'Content-Type': 'application/pdf' },
      auth: 'user',
    });
    expect(options.body).toBe(file);
    expect(JSON.stringify([path, options.query, options.headers])).not.toContain('secret-name');
  });

  it('refuses an answer that is not a paper', async () => {
    for (const body of [undefined, {}, { paperId: 'p1' }, { paperId: 5, pages: 2 }]) {
      request.mockResolvedValue(body);
      await expect(uploadPaper(file, 'c')).rejects.toThrow('Unexpected paper');
    }
  });
});

describe('fetchWorkbenchResult', () => {
  it('fetches the stored reply by requestId, and is undefined while it is still being answered', async () => {
    request.mockResolvedValueOnce({ response: 'Done.', cells: [cell] });
    expect((await fetchWorkbenchResult('a b'))?.cells).toHaveLength(1);
    expect(request.mock.calls[0][0]).toBe('picsure/ai/workbench/chat/a%20b');
    request.mockResolvedValueOnce(undefined);
    expect(await fetchWorkbenchResult('r')).toBeUndefined();
  });

  describe('while the turn runs', () => {
    const progress = {
      cells: [
        {
          cellId: 'c1',
          language: 'python',
          code: 'df.shape',
          status: 'done',
          outcome: 'SUCCEEDED',
          viewRef: 'view-1',
        },
        { language: 'python', code: 'df.age.mean()', status: 'running' },
      ],
      updates: [{ text: 'Loading the cohort' }],
    };

    it('reports what the turn has done so far, and is still undefined', async () => {
      const onprogress = vi.fn();
      request.mockResolvedValue(progress);
      expect(await fetchWorkbenchResult('r', undefined, onprogress)).toBeUndefined();
      expect(onprogress).toHaveBeenCalledTimes(1);
      expect(onprogress).toHaveBeenCalledWith(progress);
      expect(await fetchWorkbenchResult('r')).toBeUndefined();
    });

    it.each([
      ['no updates', { cells: [] }],
      ['an unknown status', { ...progress, cells: [{ ...progress.cells[1], status: 'paused' }] }],
      ['another language', { ...progress, cells: [{ ...progress.cells[1], language: 'r' }] }],
      ['an update that is not text', { ...progress, updates: [{ text: 5 }] }],
      ['a list', [progress]],
    ])('reports nothing for a malformed body (%s)', async (_name, body) => {
      const onprogress = vi.fn();
      request.mockResolvedValue(body);
      expect(await fetchWorkbenchResult('r', undefined, onprogress)).toBeUndefined();
      expect(onprogress).not.toHaveBeenCalled();
    });

    it('reports nothing for an empty 202, nor for the finished reply', async () => {
      const onprogress = vi.fn();
      request.mockResolvedValueOnce(undefined);
      expect(await fetchWorkbenchResult('r', undefined, onprogress)).toBeUndefined();
      request.mockResolvedValueOnce({ response: 'Done.', cells: [cell] });
      expect((await fetchWorkbenchResult('r', undefined, onprogress))?.response).toBe('Done.');
      expect(onprogress).not.toHaveBeenCalled();
    });
  });
});

describe('fetchView', () => {
  it('fetches the view by reference and returns its items', async () => {
    request.mockResolvedValue({ items: [{ kind: 'text', text: 'hi' }] });
    expect(await fetchView('view/1')).toEqual([{ kind: 'text', text: 'hi' }]);
    expect(request.mock.calls[0][0]).toBe('picsure/ai/workbench/view/view%2F1');
  });

  it('refuses items of an unknown kind', async () => {
    request.mockResolvedValue({ items: [{ kind: 'html', html: '<b>x</b>' }] });
    await expect(fetchView('v')).rejects.toThrow('Unexpected view');
  });

  it('refuses a table whose rows are not arrays', async () => {
    request.mockResolvedValue({
      items: [
        { kind: 'table', columns: [{ name: 'a' }], rows: ['x'], totalRows: 1, truncated: false },
      ],
    });
    await expect(fetchView('v')).rejects.toThrow('Unexpected view');
  });
});

describe('downloadCode', () => {
  it('asks for the conversation’s code in the chosen format and returns the bytes', async () => {
    const bytes = new TextEncoder().encode('print(1)').buffer;
    request.mockResolvedValue(bytes);
    expect(await downloadCode('conv 1', 'py')).toBe(bytes);
    expect(request.mock.calls[0][0]).toBe('picsure/ai/workbench/download');
    expect(request.mock.calls[0][1]).toMatchObject({
      query: { conversationId: 'conv 1', format: 'py' },
    });
  });

  it('refuses a response that is not file bytes', async () => {
    request.mockResolvedValue({ not: 'bytes' });
    await expect(downloadCode('c', 'ipynb')).rejects.toThrow('Unexpected download');
  });
});

describe('closeWorkbenchSession', () => {
  it('sends a DELETE to the session endpoint', async () => {
    request.mockResolvedValue({});
    await closeWorkbenchSession();
    expect(request.mock.calls[0][0]).toBe('picsure/ai/workbench/session');
    expect(request.mock.calls[0][1]).toMatchObject({ method: 'DELETE' });
  });
});
