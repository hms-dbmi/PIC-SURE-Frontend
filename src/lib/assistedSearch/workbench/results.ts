import { marked } from 'marked';

import type { CellItem, ChatCell } from './types.ts';

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const isWarning = (item: CellItem) => item.kind === 'text' && item.stream === 'stderr';

/** What the outputs are, such as "1 table, 2 figures"; blank for none. Warnings and errors are shown apart. */
export function describeItems(items: CellItem[]): string {
  const of = (kind: CellItem['kind']) =>
    items.filter((item) => item.kind === kind && !isWarning(item)).length;
  return [
    of('table') && count(of('table'), 'table'),
    of('figure') && count(of('figure'), 'figure'),
    of('text') && 'text',
    of('withheld') && count(of('withheld'), 'withheld item'),
  ]
    .filter(Boolean)
    .join(', ');
}

/** `stderr` also carries progress bars and logging, which are not warnings. */
export function warningLabel(text: string): string {
  const warnings = text.match(/\b\w*Warning:/g)?.length ?? 0;
  return warnings ? count(warnings, 'warning') : 'Messages';
}

/** The last cell the assistant stood by: an earlier failure it recovered from is no news. */
export const lastKept = (cells: ChatCell[]): ChatCell | undefined =>
  cells.findLast((cell) => !cell.change);

export type NewResults = 'ready' | 'attention';

/** Whether a reply has something worth opening the workspace for. */
export function resultsIn(reply: { text: string; cells?: ChatCell[] }): NewResults | undefined {
  const cells = reply.cells ?? [];
  const last = lastKept(cells);
  if (last && last.outcome !== 'SUCCEEDED') return 'attention';
  if (cells.some((cell) => !cell.change && cell.viewRef)) return 'ready';
  return marked.lexer(reply.text).some((token) => token.type === 'table') ? 'ready' : undefined;
}
