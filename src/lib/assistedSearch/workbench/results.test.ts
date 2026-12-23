import { describe, expect, it } from 'vitest';

import { describeItems, lastKept, resultsIn, warningLabel } from './results.ts';
import type { CellItem, ChatCell } from './types.ts';

const cell = (over: Partial<ChatCell> = {}): ChatCell => ({
  cellId: 'c1',
  language: 'python',
  code: 'x',
  outcome: 'SUCCEEDED',
  viewRef: 'v1',
  ...over,
});
const table: CellItem = { kind: 'table', columns: [], rows: [], totalRows: 0, truncated: false };
const figure: CellItem = { kind: 'figure', png: 'AA==' };
const text: CellItem = { kind: 'text', text: 'hi', stream: 'stdout' };

describe('describeItems', () => {
  it.each([
    [[], ''],
    [[table], '1 table'],
    [[table, figure, figure], '1 table, 2 figures'],
    [[text], 'text'],
    [[text, text, table], '1 table, text'],
    [[{ kind: 'withheld', reason: 'x' }], '1 withheld item'],
    [[{ kind: 'text', text: 'w', stream: 'stderr' }], ''],
    [[{ kind: 'error', ename: 'E', evalue: '', traceback: [] }], ''],
  ] as [CellItem[], string][])('describes %#', (items, expected) => {
    expect(describeItems(items)).toBe(expected);
  });
});

describe('warningLabel', () => {
  it('counts warnings, and calls anything else messages', () => {
    expect(warningLabel('/tmp/x.py:2: FutureWarning: soon\n  code')).toBe('1 warning');
    expect(warningLabel('a: UserWarning: x\nb: RuntimeWarning: y')).toBe('2 warnings');
    expect(warningLabel('100%|####| 3/3')).toBe('Messages');
  });
});

describe('lastKept', () => {
  it('passes over replaced and dropped cells', () => {
    const kept = cell({ cellId: 'a' });
    expect(lastKept([kept, cell({ cellId: 'b', change: { kind: 'dropped' } })])).toBe(kept);
    expect(lastKept([cell({ change: { kind: 'dropped' } })])).toBeUndefined();
  });
});

describe('resultsIn', () => {
  it('finds none in a text reply', () => {
    expect(resultsIn({ text: 'Use a | b, not c.' })).toBeUndefined();
    expect(resultsIn({ text: 'Sure.', cells: [] })).toBeUndefined();
  });

  it('finds cell output, and a table in the reply', () => {
    expect(resultsIn({ text: 'Done.', cells: [cell()] })).toBe('ready');
    expect(resultsIn({ text: 'Here:\n\n| a | b |\n| --- | --- |\n| 1 | 2 |' })).toBe('ready');
  });

  it('asks for a look when the last kept cell failed, not when an earlier one did', () => {
    const failed = cell({ outcome: 'ERRORED' });
    expect(resultsIn({ text: '', cells: [cell(), failed] })).toBe('attention');
    expect(
      resultsIn({ text: '', cells: [cell({ outcome: 'TIMED_OUT', viewRef: undefined })] }),
    ).toBe('attention');
    expect(resultsIn({ text: '', cells: [failed, cell()] })).toBe('ready');
  });

  it('ignores cells that were all dropped, or that have no output', () => {
    expect(resultsIn({ text: '', cells: [cell({ change: { kind: 'dropped' } })] })).toBeUndefined();
    expect(resultsIn({ text: '', cells: [cell({ viewRef: undefined })] })).toBeUndefined();
  });
});
