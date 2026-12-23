// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/svelte';

let fetchView = vi.fn();
vi.mock('./api.ts', () => ({ fetchView: (...args: unknown[]) => fetchView(...args) }));

import WorkbenchCells from './WorkbenchCells.svelte';
import type { ChatCell } from './types.ts';

const cell = (over: Partial<ChatCell> = {}): ChatCell => ({
  cellId: 'c1',
  language: 'python',
  code: 'print(1)',
  outcome: 'SUCCEEDED',
  viewRef: 'view-1',
  ...over,
});

beforeEach(() => {
  fetchView = vi.fn();
});

describe('WorkbenchCells', () => {
  it('shows the cells in the order given, each with its fetched output', async () => {
    fetchView.mockImplementation(async (ref: string) => [{ kind: 'text', text: `out ${ref}` }]);
    render(WorkbenchCells, {
      cells: [
        cell({ cellId: 'a', code: 'one', viewRef: 'v1' }),
        cell({ cellId: 'b', code: 'two', viewRef: 'v2' }),
      ],
    });
    await waitFor(() => expect(screen.getAllByTestId('workbench-text')).toHaveLength(2));
    expect(screen.getAllByTestId('workbench-cell-code').map((c) => c.textContent?.trim())).toEqual([
      'one',
      'two',
    ]);
    expect(screen.getAllByTestId('workbench-text').map((t) => t.textContent)).toEqual([
      'out v1',
      'out v2',
    ]);
  });

  it('shows a progress indicator while the output is loading', async () => {
    let finish: (items: unknown[]) => void = () => {};
    fetchView.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(WorkbenchCells, { cells: [cell()] });
    expect(screen.getByTestId('workbench-progress')).toBeTruthy();
    finish([{ kind: 'text', text: 'done' }]);
    await waitFor(() => expect(screen.queryByTestId('workbench-progress')).toBeNull());
  });

  it('shows "no longer available" on a 404 and keeps the other cells', async () => {
    fetchView.mockImplementation(async (ref: string) => {
      if (ref === 'gone') throw Object.assign(new Error('not found'), { status: 404 });
      return [{ kind: 'text', text: 'still here' }];
    });
    render(WorkbenchCells, {
      cells: [cell({ cellId: 'a', viewRef: 'gone' }), cell({ cellId: 'b', viewRef: 'ok' })],
    });
    await waitFor(() => expect(screen.getByTestId('workbench-unavailable')).toBeTruthy());
    expect(screen.getByTestId('workbench-text').textContent).toBe('still here');
  });

  it('treats any other failure to load as unavailable too, without throwing', async () => {
    // A plain function, not a spy: with a spy, vitest fails this test on the rejection although the component handles it.
    fetchView = (async () => {
      throw Object.assign(new Error('network'), { status: 503 });
    }) as never;
    render(WorkbenchCells, { cells: [cell()] });
    await waitFor(() => expect(screen.getByTestId('workbench-unavailable')).toBeTruthy());
  });

  it('fetches nothing for a cell without a view, and still shows its timeout', () => {
    render(WorkbenchCells, { cells: [cell({ viewRef: undefined, outcome: 'TIMED_OUT' })] });
    expect(fetchView).not.toHaveBeenCalled();
    expect(screen.getByTestId('workbench-timeout')).toBeTruthy();
  });

  it('marks dropped and replaced cells without fetching a view for them again', async () => {
    fetchView.mockResolvedValue([]);
    render(WorkbenchCells, {
      cells: [cell({ cellId: 'a', change: { kind: 'replaced', by: 'b' } }), cell({ cellId: 'b' })],
    });
    await waitFor(() => expect(screen.getAllByTestId('workbench-cell')).toHaveLength(2));
    expect(screen.getAllByTestId('workbench-change')).toHaveLength(1);
  });
});

describe('WorkbenchCells numbering', () => {
  it('numbers the cells and points a replaced cell at the number of its replacement', async () => {
    fetchView = vi.fn(async () => []);
    render(WorkbenchCells, {
      cells: [
        cell({ cellId: 'x1', viewRef: undefined, change: { kind: 'replaced', by: 'x3' } }),
        cell({ cellId: 'x2', viewRef: undefined }),
        cell({ cellId: 'x3', viewRef: undefined }),
      ],
    });
    expect(
      screen.getAllByTestId('workbench-cell-number').map((n) => n.textContent?.trim()),
    ).toEqual(['Cell 2', 'Cell 3', 'Cell 1']);
    expect(screen.getByTestId('workbench-change').textContent).toMatch(/replaced by cell 3/i);
  });
});

describe('WorkbenchCells in a closed session', () => {
  it('fetches nothing, keeps the code, and says the results no longer open', () => {
    fetchView = vi.fn(async () => []);
    render(WorkbenchCells, { cells: [cell(), cell({ cellId: 'c2', code: 'two' })], closed: true });
    expect(fetchView).not.toHaveBeenCalled();
    expect(screen.getAllByTestId('workbench-cell-code')).toHaveLength(2);
    const notes = screen.getAllByTestId('workbench-closed');
    expect(notes).toHaveLength(2);
    expect(notes[0].textContent).toMatch(/session is closed.*no longer open/i);
    expect(screen.queryByTestId('workbench-progress')).toBeNull();
  });
});

describe('WorkbenchCells earlier attempts', () => {
  it('folds replaced and dropped cells into one line, with their numbers', () => {
    fetchView = vi.fn(async () => []);
    render(WorkbenchCells, {
      cells: [
        cell({ cellId: 'a', viewRef: undefined, change: { kind: 'replaced', by: 'c' } }),
        cell({ cellId: 'b', viewRef: undefined, change: { kind: 'dropped' } }),
        cell({ cellId: 'c', viewRef: undefined }),
      ],
    });
    const earlier = screen.getByTestId<HTMLDetailsElement>('workbench-earlier');
    expect(earlier.open).toBe(false);
    expect(earlier.querySelector('summary')?.textContent?.trim()).toBe('2 earlier attempts');
    expect(earlier.textContent).toContain('Cell 1');
    expect(earlier.textContent).toContain('Cell 2');
    expect(earlier.textContent).not.toContain('Cell 3python');
  });

  it('has no such line when every cell was kept', () => {
    fetchView = vi.fn(async () => []);
    render(WorkbenchCells, { cells: [cell()] });
    expect(screen.queryByTestId('workbench-earlier')).toBeNull();
  });
});
