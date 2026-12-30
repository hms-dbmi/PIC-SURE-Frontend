import type { AttachedPaper, ChatCell, CohortLoad, TurnUpdate } from './../workbench/types.ts';
import type { GenomicClause, PhenotypicClause } from '#lib/query/query.ts';

/** The slimmed facet shape the AI service reads and writes; the UI's `Facet` is display state. */
export type SlimFacet = { category: string; name: string };

/** The three query fields the assistant may set. The rest of the researcher's query is theirs. */
export type ChatQuery = {
  select: string[];
  phenotypicClause: PhenotypicClause | null;
  genomicFilters: GenomicClause[];
};

/** Everything on the researcher's screen that a chat turn can read or change. */
export type ScreenState = {
  query: ChatQuery;
  facets: SlimFacet[];
  search: string;
};

export type ScreenPart = keyof ScreenState;

export type ChatRequest = {
  message: string;
  conversationId: string;
  requestId: string;
  /** True on Discover, so the assistant counts with open access only. */
  openAccess?: boolean;
  query?: ChatQuery;
  facets?: SlimFacet[];
  search?: string;
  /** The conversation's paper. Workbench turns only. */
  paperId?: string;
};

/** Each of `query`/`facets`/`search` is present only when the turn changed it. */
export type ChatResponse = {
  response: string;
  query?: ChatQuery;
  facets?: SlimFacet[];
  search?: string;
  /** Something about the service itself, such as that the earlier conversation was closed for room. */
  notice?: string;
  /** Workbench turns only. */
  cells?: ChatCell[];
  cohortLoads?: CohortLoad[];
  /** What the assistant sent while it was still working, in the order sent. */
  updates?: TurnUpdate[];
  /** The turn ran out of steps and kept what it had: sending "continue" carries on from it. */
  unfinished?: boolean;
  /** Workbench turns only, where draft reports are switched on. */
  report?: ReportState;
};

/** Whether a draft report of the analysis could be written, or is written and can be downloaded. */
export type ReportState = 'available' | 'ready';

export type ChatMessage = {
  /** The turn's requestId, shared by the user message and its reply. */
  id: string;
  role: 'user' | 'assistant';
  text: string;
  failed?: boolean;
  /** A restored reply still being fetched back; not shown until it is. Never saved. */
  loading?: boolean;
  /** The reply could not be fetched back after a refresh; shown as an error, never saved. */
  unloaded?: boolean;
  /** The service's note beside the reply, shown apart from it. */
  notice?: string;
  /** The rest of a workbench reply; fetched back with the reply, never saved. */
  cells?: ChatCell[];
  cohortLoads?: CohortLoad[];
  updates?: TurnUpdate[];
  /** Fetched back with the reply, never saved. */
  unfinished?: boolean;
  /** Fetched back with the reply, never saved. */
  report?: ReportState;
  /** Parts of the screen this reply changed. */
  changed?: ScreenPart[];
  /** The screen as it was before this reply changed it. */
  before?: ScreenState;
  /** The screen as it was just after this reply changed it; undo and redo only apply while it holds. */
  after?: ScreenState;
  undone?: boolean;
  /** Saved with the thread, unlike `cells`. */
  sessionClosed?: boolean;
  /** The researcher stopped waiting on this turn, so a refresh does not bring its reply back. */
  stopped?: boolean;
  /** The reply proposed changes that could not be put on screen. */
  applyFailed?: boolean;
};

/**
 * A chat as kept in the tab's session storage. Assistant replies are kept without their text or
 * notice, and a failed turn keeps only our own error text; the service returns the rest.
 */
export type SavedChat = {
  conversationId: string | null;
  messages: ChatMessage[];
  open: boolean;
  savedAt: number;
  /** Which kind of page the conversation is from: true for Discover. */
  openAccess?: boolean;
  paper?: AttachedPaper;
};
