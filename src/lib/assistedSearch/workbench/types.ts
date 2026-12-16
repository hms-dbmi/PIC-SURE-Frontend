// Output is only ever data (text, a table object, base64 PNG bytes), never HTML.

export type CellOutcome = 'SUCCEEDED' | 'ERRORED' | 'TIMED_OUT';

export type TableColumn = { name: string; dtype?: string };

export type CellItem =
  | { kind: 'text'; text: string }
  | {
      kind: 'table';
      columns: TableColumn[];
      rows: unknown[][];
      totalRows: number;
      truncated: boolean;
    }
  | { kind: 'figure'; png: string; alt?: string }
  | { kind: 'error'; ename: string; evalue: string; traceback: string[] }
  /** The service kept an output from the browser; the reason is plain words. */
  | { kind: 'withheld'; reason: string };

export type CellChange = { kind: 'replaced'; by: string } | { kind: 'dropped' };

export type WorkbenchCell = {
  cellId: string;
  language: 'python';
  code: string;
  status: 'running' | 'done';
  outcome?: CellOutcome;
  closed?: boolean;
  /** The output could not be fetched back (the view expired or the session closed). */
  unavailable?: boolean;
  items: CellItem[];
  change?: CellChange;
};

export type CohortLoad = { rows: number; columns: number };

/** A cell as the chat reply lists it. Its output is not in the reply: fetch `viewRef`. */
export type ChatCell = {
  cellId: string;
  language: 'python';
  code: string;
  outcome: CellOutcome;
  viewRef?: string;
  change?: CellChange;
};
