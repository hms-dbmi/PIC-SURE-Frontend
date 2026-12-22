// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/svelte';

const api = vi.hoisted(() => ({ fetchView: vi.fn() }));
vi.mock('./api.ts', () => api);

import TurnProgress from './TurnProgress.svelte';
import type { ProgressCell } from './types.ts';

const running: ProgressCell = { language: 'python', code: 'df.age.mean()', status: 'running' };
const done: ProgressCell = {
  cellId: 'c1',
  language: 'python',
  code: 'df.shape',
  status: 'done',
  outcome: 'SUCCEEDED',
  viewRef: 'view-1',
};

beforeEach(() => api.fetchView.mockReset());

describe('TurnProgress', () => {
  it('shows a running cell’s code and that it is running', () => {
    render(TurnProgress, { progress: { cells: [running], updates: [] } });
    expect(screen.getByTestId('workbench-cell-code').textContent).toContain('df.age.mean()');
    expect(screen.getByTestId('workbench-progress').textContent).toContain('Running');
  });

  it('shows a finished cell without the indicator, and does not fetch its output', () => {
    render(TurnProgress, { progress: { cells: [done], updates: [] } });
    expect(screen.getByTestId('workbench-cell-code').textContent).toContain('df.shape');
    expect(screen.queryByTestId('workbench-progress')).toBeNull();
    expect(api.fetchView).not.toHaveBeenCalled();
  });

  it('turns a running cell into a finished one in place', async () => {
    const { rerender } = render(TurnProgress, { progress: { cells: [running], updates: [] } });
    const cell = screen.getByTestId('workbench-cell');
    await rerender({
      progress: { cells: [{ ...done, code: running.code }, running], updates: [] },
    });
    expect(screen.getAllByTestId('workbench-cell')).toHaveLength(2);
    expect(screen.getAllByTestId('workbench-cell')[0]).toBe(cell);
    expect(screen.getAllByTestId('workbench-progress')).toHaveLength(1);
  });

  it('shows the updates in order above the cells, in a polite live region', () => {
    render(TurnProgress, {
      progress: {
        cells: [running],
        updates: [{ text: 'Matched 3 of 4' }, { text: '**Loading**' }],
      },
    });
    const updates = screen.getAllByTestId('workbench-update');
    expect(updates.map((u) => u.textContent?.trim())).toEqual(['Matched 3 of 4', 'Loading']);
    expect(updates[1].closest('[aria-live="polite"]')).toBeTruthy();
    expect(
      updates[1].compareDocumentPosition(screen.getByTestId('workbench-cell')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('has its live region on the page before the first update, so that one is announced too', () => {
    const { container } = render(TurnProgress, { progress: undefined });
    expect(container.querySelector('[aria-live="polite"]')).toBeTruthy();
    expect(screen.queryByTestId('workbench-update')).toBeNull();
  });

  it('never renders markup from an update', () => {
    const { container } = render(TurnProgress, {
      progress: { cells: [], updates: [{ text: 'a <script>window.x = 1</script><img src=x>' }] },
    });
    expect(container.querySelector('script, img')).toBeNull();
    expect(screen.getByTestId('workbench-update').textContent).toContain('<script>');
  });
});
