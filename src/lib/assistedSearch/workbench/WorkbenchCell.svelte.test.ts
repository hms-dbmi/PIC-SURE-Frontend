// @vitest-environment happy-dom

import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/svelte';

import WorkbenchCell from './WorkbenchCell.svelte';
import type { CellItem, WorkbenchCell as Cell } from './types.ts';

const cell = (over: Partial<Cell> = {}): Cell => ({
  cellId: 'c1',
  language: 'python',
  code: 'print(1)',
  status: 'done',
  outcome: 'SUCCEEDED',
  items: [],
  ...over,
});

const table = (rows: unknown[][], totalRows = rows.length): CellItem => ({
  kind: 'table',
  columns: [{ name: 'age' }, { name: 'sex' }],
  rows,
  totalRows,
  truncated: false,
});

describe('WorkbenchCell', () => {
  it('shows the language and the code', () => {
    render(WorkbenchCell, { cell: cell({ code: 'df.describe()' }) });
    expect(screen.getByTestId('workbench-cell-language').textContent).toContain('python');
    expect(screen.getByTestId('workbench-cell-code').textContent).toContain('df.describe()');
  });

  it('starts with the code collapsed behind a summary of its length', () => {
    render(WorkbenchCell, { cell: cell({ code: 'a = 1\nb = 2\nprint(a + b)\n' }) });
    const code = screen.getByTestId('workbench-cell-code').closest('details');
    expect(code).not.toBeNull();
    expect(code?.open).toBe(false);
    expect(code?.querySelector('summary')?.textContent?.trim()).toBe('Code (3 lines)');
  });

  it('keeps an error message in view and collapses its traceback', () => {
    render(WorkbenchCell, {
      cell: cell({
        items: [{ kind: 'error', ename: 'KeyError', evalue: 'age', traceback: ['line 13'] }],
      }),
    });
    expect(screen.getByText('KeyError: age').closest('details')).toBeNull();
    const trace = screen.getByText('line 13').closest('details');
    expect(trace).not.toBeNull();
    expect(trace?.open).toBe(false);
  });

  it('renders a table with its columns and rows', () => {
    render(WorkbenchCell, {
      cell: cell({
        items: [
          table([
            [40, 'F'],
            [52, 'M'],
          ]),
        ],
      }),
    });
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent?.trim());
    expect(headers).toEqual(['age', 'sex']);
    expect(screen.getAllByTestId('workbench-table-row')).toHaveLength(2);
  });

  it('renders table cell content as text, never as HTML', () => {
    const evil = '<script>window.__pwned = 1</script><img src=x>';
    const { container } = render(WorkbenchCell, { cell: cell({ items: [table([[evil, 'F']])] }) });
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain(evil);
  });

  it('pages a long table instead of drawing every row', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => [i, 'F']);
    render(WorkbenchCell, { cell: cell({ items: [table(rows)] }) });
    expect(screen.getAllByTestId('workbench-table-row')).toHaveLength(10);
    await fireEvent.click(screen.getByTestId('workbench-table-next'));
    expect(screen.getAllByTestId('workbench-table-row')[0].textContent).toContain('10');
  });

  it('says when a table is a part of the rows', () => {
    render(WorkbenchCell, {
      cell: cell({
        items: [{ ...(table([[1, 'F']], 20000) as object), truncated: true } as CellItem],
      }),
    });
    expect(screen.getByTestId('workbench-table-note').textContent).toContain('20,000');
  });

  it('renders a figure as an image and never as markup', () => {
    const { container } = render(WorkbenchCell, {
      cell: cell({ items: [{ kind: 'figure', png: 'iVBORw0KGgo=', alt: 'Age by sex' }] }),
    });
    const img = container.querySelector('img') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(img.getAttribute('alt')).toBe('Age by sex');
  });

  it('does not draw a figure whose bytes are not base64', () => {
    const { container } = render(WorkbenchCell, {
      cell: cell({ items: [{ kind: 'figure', png: '" onerror="x' }] }),
    });
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByTestId('workbench-withheld').textContent).toMatch(/withheld/i);
  });

  it('renders text output as plain text', () => {
    const { container } = render(WorkbenchCell, {
      cell: cell({ items: [{ kind: 'text', text: '<b>mean</b> 4.2' }] }),
    });
    expect(container.querySelector('b')).toBeNull();
    expect(screen.getByTestId('workbench-text').textContent).toBe('<b>mean</b> 4.2');
  });

  it('says the session is closed, and shows no output, for a closed cell', () => {
    render(WorkbenchCell, {
      cell: cell({ closed: true, items: [{ kind: 'text', text: 'stale' }] }),
    });
    expect(screen.getByTestId('workbench-closed').textContent).toMatch(
      /session is closed.*no longer open/i,
    );
    expect(screen.queryByTestId('workbench-text')).toBeNull();
  });

  it('shows "no longer available" for an unavailable result', () => {
    render(WorkbenchCell, { cell: cell({ unavailable: true }) });
    expect(screen.getByTestId('workbench-unavailable').textContent).toContain(
      'This result is no longer available',
    );
  });

  it('says an item was withheld and why', () => {
    render(WorkbenchCell, {
      cell: cell({ items: [{ kind: 'withheld', reason: 'It listed one row per participant.' }] }),
    });
    const note = screen.getByTestId('workbench-withheld').textContent ?? '';
    expect(note).toMatch(/withheld/i);
    expect(note).toContain('It listed one row per participant.');
  });

  it('shows a progress indicator while the cell runs', () => {
    render(WorkbenchCell, { cell: cell({ status: 'running', outcome: undefined }) });
    expect(screen.getByTestId('workbench-progress')).toBeTruthy();
  });

  it('shows a timeout message for a timed-out cell', () => {
    render(WorkbenchCell, { cell: cell({ outcome: 'TIMED_OUT' }) });
    expect(screen.getByTestId('workbench-timeout').textContent).toMatch(/time limit/i);
  });

  it('shows the error and traceback of a failed cell, without colour codes', () => {
    render(WorkbenchCell, {
      cell: cell({
        outcome: 'ERRORED',
        items: [
          {
            kind: 'error',
            ename: 'KeyError',
            evalue: "'bmi'",
            traceback: ['\u001b[0;31mKeyError\u001b[0m: bmi'],
          },
        ],
      }),
    });
    const text = screen.getByTestId('workbench-error').textContent ?? '';
    expect(text).toContain('KeyError');
    expect(text).toContain("'bmi'");
    expect(text).not.toContain('\u001b');
  });

  it('has no download or export control on tables and figures', () => {
    render(WorkbenchCell, {
      cell: cell({
        items: [table([[1, 'F']]), { kind: 'figure', png: 'iVBORw0KGgo=' }],
      }),
    });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.queryByText(/download|export/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /download|export|save/i })).toBeNull();
  });

  it('numbers the cell and marks a replaced cell with the number of the cell that replaced it', () => {
    const { unmount } = render(WorkbenchCell, {
      cell: cell({ change: { kind: 'replaced', by: 'c4' } }),
      number: 2,
      replacedBy: 4,
    });
    expect(screen.getByTestId('workbench-cell-number').textContent).toContain('Cell 2');
    expect(screen.getByTestId('workbench-change').textContent).toMatch(/replaced by cell 4/i);
    unmount();
    const second = render(WorkbenchCell, {
      cell: cell({ change: { kind: 'replaced', by: 'c9' } }),
      number: 2,
    });
    expect(screen.getByTestId('workbench-change').textContent).toMatch(/replaced by a later cell/i);
    second.unmount();
    render(WorkbenchCell, { cell: cell({ change: { kind: 'dropped' } }) });
    expect(screen.getByTestId('workbench-change').textContent).toMatch(/dropped/i);
  });

  it('does not mark a kept cell', () => {
    render(WorkbenchCell, { cell: cell() });
    expect(screen.queryByTestId('workbench-change')).toBeNull();
  });
});

describe('WorkbenchCell never renders service text as HTML', () => {
  const evil = '<img src=x onerror="window.__pwned=1"><script>window.__pwned=1</script>';

  it('shows error name, message and traceback, a withheld reason and the code as text', () => {
    const { container } = render(WorkbenchCell, {
      cell: cell({
        code: evil,
        outcome: 'ERRORED',
        items: [
          { kind: 'error', ename: evil, evalue: evil, traceback: [evil] },
          { kind: 'withheld', reason: evil },
        ],
      }),
    });
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain(evil);
  });

  it('keeps figure alt text inside the attribute', () => {
    const { container } = render(WorkbenchCell, {
      cell: cell({ items: [{ kind: 'figure', png: 'iVBORw0KGgo=', alt: '"><script>x</script>' }] }),
    });
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('"><script>x</script>');
  });
});

describe('WorkbenchCell output', () => {
  const output = () => screen.getByTestId<HTMLDetailsElement>('workbench-output');
  const text = (value: string, stream?: 'stdout' | 'stderr'): CellItem => ({
    kind: 'text',
    text: value,
    stream,
  });

  it('starts open, says what it holds, and can be collapsed in place', async () => {
    render(WorkbenchCell, {
      cell: cell({ items: [table([[1, 'F']]), { kind: 'figure', png: 'iVBORw0KGgo=' }] }),
    });
    expect(output().open).toBe(true);
    expect(output().querySelector('summary')?.textContent?.trim()).toBe(
      'Output: 1 table, 1 figure',
    );
    expect(output().contains(screen.getByTestId('workbench-table'))).toBe(true);
  });

  it('collapses warnings to one line, apart from the output', () => {
    render(WorkbenchCell, {
      cell: cell({
        items: [text('x.py:1: FutureWarning: soon', 'stderr'), text('mean 4.2', 'stdout')],
      }),
    });
    const warnings = screen.getByTestId<HTMLDetailsElement>('workbench-warnings');
    expect(warnings.open).toBe(false);
    expect(warnings.querySelector('summary')?.textContent?.trim()).toBe('1 warning');
    expect(output().textContent).not.toContain('FutureWarning');
    expect(output().textContent).toContain('mean 4.2');
  });

  it('draws no empty output for only warnings, an error, or nothing', () => {
    const { unmount } = render(WorkbenchCell, { cell: cell({ items: [text('w', 'stderr')] }) });
    expect(screen.queryByTestId('workbench-output')).toBeNull();
    unmount();
    const second = render(WorkbenchCell, { cell: cell({ items: [] }) });
    expect(screen.queryByTestId('workbench-output')).toBeNull();
    second.unmount();
    render(WorkbenchCell, {
      cell: cell({ items: [{ kind: 'error', ename: 'E', evalue: 'x', traceback: [] }] }),
    });
    expect(screen.queryByTestId('workbench-output')).toBeNull();
    expect(screen.getByTestId('workbench-error')).toBeTruthy();
  });

  it('keeps the error outside the output, so collapsing does not hide it', () => {
    render(WorkbenchCell, {
      cell: cell({
        outcome: 'ERRORED',
        items: [text('before'), { kind: 'error', ename: 'KeyError', evalue: 'x', traceback: [] }],
      }),
    });
    expect(output().contains(screen.getByTestId('workbench-error'))).toBe(false);
  });

  it('colours terminal output, and leaves no codes in it', () => {
    render(WorkbenchCell, { cell: cell({ items: [text('\u001b[31mred\u001b[0m plain')] }) });
    const shown = screen.getByTestId('workbench-text');
    expect(shown.textContent).toBe('red plain');
    expect(shown.querySelector('[data-color="red"]')?.textContent).toBe('red');
  });

  it('lines numbers up on the right', () => {
    render(WorkbenchCell, {
      cell: cell({
        items: [
          table([
            [1, 'F'],
            [null, 'M'],
          ]),
        ],
      }),
    });
    const [age, sex] = screen.getAllByRole('columnheader');
    expect(age.className).toContain('text-right');
    expect(sex.className).not.toContain('text-right');
  });
});
