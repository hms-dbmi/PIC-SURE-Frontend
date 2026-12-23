// Output is only ever data (text, a table object, base64 PNG bytes), never HTML.

export type CellOutcome = 'SUCCEEDED' | 'ERRORED' | 'TIMED_OUT';

export type TableColumn = { name: string; dtype?: string };

export type CellItem =
  /** `stream` is absent for a result shown as text. */
  | { kind: 'text'; text: string; stream?: 'stdout' | 'stderr' | null }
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

/** A message the assistant sent while still working on the turn: the markdown a reply allows. */
export type TurnUpdate = { text: string };

/** What the service answers to an upload. `figuresReadable`: the assistant can look at the pages too, not only their text. */
export type PaperUpload = { paperId: string; pages: number; figuresReadable?: boolean };

/** The paper of a conversation. Its file name stays in this browser. */
export type AttachedPaper = { id: string; name: string } & Omit<PaperUpload, 'paperId'>;

/** A cell of a turn that is still running. `cellId`, `outcome` and `viewRef` come once it is done. */
export type ProgressCell = {
  cellId?: string;
  language: 'python';
  code: string;
  status: 'running' | 'done';
  outcome?: CellOutcome;
  viewRef?: string;
};

/** What a running turn has done so far, in the order it happened. */
export type TurnProgress = { cells: ProgressCell[]; updates: TurnUpdate[] };
