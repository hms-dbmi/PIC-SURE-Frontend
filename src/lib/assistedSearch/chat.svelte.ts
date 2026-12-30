import { changedParts, partsOf, pickParts, sameParts } from './model/screen.ts';
import type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ReportState,
  SavedChat,
  ScreenPart,
  ScreenState,
} from './model/types.ts';
import { resultsIn, type NewResults } from './workbench/results.ts';
import type { AttachedPaper, PaperUpload, TurnProgress } from './workbench/types.ts';

export type ChatStore = {
  /** The saved chat, or null when there is none or it has expired. */
  load: () => SavedChat | null;
  save: (chat: SavedChat) => void;
  clear: () => void;
};

/** Whether the latest change of a reply can be taken back or redone, or the screen has moved on. */
export type UndoState = 'undo' | 'redo' | 'locked';

export type ChatDeps = {
  readScreen: () => ScreenState;
  /** Whether the page being asked from gives open-access counts. */
  openAccess?: () => boolean;
  /** `stillWanted` is asked just before the first write; when it says no, nothing is written. */
  applyScreen: (parts: Partial<ScreenState>, stillWanted?: () => boolean) => Promise<void>;
  send: (request: ChatRequest, signal: AbortSignal) => Promise<ChatResponse>;
  /** `onprogress` gets what the turn has done so far, when it is still running and says so. */
  fetchResult: (
    requestId: string,
    signal: AbortSignal,
    onprogress?: (progress: TurnProgress) => void,
  ) => Promise<ChatResponse | undefined>;
  /** Whether to ask what a turn has done so far while its own request is still outstanding. */
  followProgress?: () => boolean;
  /** Attaches a paper to the conversation. Without it, none can be attached. */
  uploadPaper?: (file: File, conversationId: string, signal: AbortSignal) => Promise<PaperUpload>;
  newId: () => string;
  log?: (action: string, details?: Record<string, unknown>) => void;
  store?: ChatStore;
  /** Calls back whenever anything on the researcher's screen may have changed; returns a stop. */
  watch?: (onchange: () => void) => () => void;
  /** How long to wait on a turn before asking for its stored reply instead. */
  patienceMs?: number;
  pollMs?: number;
  maxPolls?: number;
};

// Recovery is automatic (the stored reply is fetched by requestId), so there is no retry button;
// what is left to the researcher is sending the message again.
export const FALLBACK_ERROR =
  'Sorry, the assistant could not answer that. You can send your message again, or put it another way.';
export const TIMEOUT_ERROR =
  'Sorry, the assistant took too long to answer. You can send your message again, or come back to it later.';

export const REPLY_UNAVAILABLE =
  'This reply is no longer available. The service only keeps a conversation for a short while.';
export const REPLY_NOT_LOADED = 'This reply could not be loaded. Refresh the page to try again.';

export const PAPER_ERROR = 'The paper could not be attached. Please try again.';
export const PAPER_GONE_ERROR = 'The paper is no longer available. Please attach it again.';
const PAPER_NOT_PDF = 'Only PDF files are accepted.';
const PAPER_TOO_LARGE = 'This PDF is over the 10 MB limit.';
const PAPER_ALREADY_ATTACHED =
  'This conversation already has a paper. Start a new conversation to use a different one.';
/** The most the gateway lets through; the service may be set lower, and says so itself. */
const PAPER_MAX_BYTES = 10 * 1024 * 1024;

// The only prose that may be saved: ours, never the model's or the service's.
const SAVED_ERRORS = new Set([FALLBACK_ERROR, TIMEOUT_ERROR, REPLY_UNAVAILABLE, PAPER_GONE_ERROR]);

// A reply is saved as booleans, numbers and the validated query and facets only; its text and
// notice come back from the service. A failed turn keeps its message only when it is one of ours.
const forStorage = (m: ChatMessage): ChatMessage => {
  if (m.role !== 'assistant') return m;
  const saved = { ...m, text: '' };
  delete saved.notice;
  delete saved.unfinished;
  delete saved.report;
  delete saved.cells;
  delete saved.cohortLoads;
  delete saved.updates;
  delete saved.unloaded;
  delete saved.loading;
  if (m.failed) {
    saved.text = SAVED_ERRORS.has(m.text) ? m.text : FALLBACK_ERROR;
    for (const key of ['changed', 'before', 'after', 'undone', 'applyFailed'] as const) {
      delete saved[key];
    }
  }
  return saved;
};

// Anything else is ignored rather than failing the reply it came with.
const isReportState = (v: unknown): v is ReportState => v === 'available' || v === 'ready';

/** Raised when the stored reply never turned up within the polling budget. */
class TurnTimedOut extends Error {
  constructor() {
    super(TIMEOUT_ERROR);
  }
}

const statusOf = (e: unknown) => (e as { status?: number } | undefined)?.status;

// A dropped connection, a conflict, or a gateway giving up on a slow turn says nothing about the
// turn itself, which the service may still finish and keep under its requestId. A 5xx that carries
// the service's own message is its answer, not the gateway's, and is final.
const isTransient = (e: unknown) => {
  const status = statusOf(e);
  if (status === undefined || status === 408 || status === 409) return true;
  const answered = Boolean((e as { body?: { message?: unknown } } | undefined)?.body?.message);
  return [502, 503, 504].includes(status) && !answered;
};

// An ApiError carries the parsed response as `body`, but its `message` may itself be the service's
// JSON error as text, so the text to show can be one level down.
function messageOf(e: unknown): string {
  let text = (e as { body?: { message?: unknown } } | undefined)?.body?.message;
  if (typeof text === 'string' && text.trimStart().startsWith('{')) {
    try {
      text = (JSON.parse(text) as { message?: unknown }).message;
    } catch {
      // not JSON after all; show it as it is
    }
  }
  return typeof text === 'string' && text ? text : FALLBACK_ERROR;
}

const errorTypeOf = (e: unknown) => {
  const type = (e as { body?: { errorType?: unknown } } | undefined)?.body?.errorType;
  return typeof type === 'string' ? type : undefined;
};

const isPaperGone = (e: unknown) => statusOf(e) === 410 && errorTypeOf(e) === 'paper_gone';

// Some systems give a PDF no type, so its name decides then. The service checks the content.
const isPdf = (file: File) =>
  file.type === 'application/pdf' || (!file.type && /\.pdf$/i.test(file.name));

// Only a refusal from the paper endpoint is worded for the researcher; the gateway refuses a large
// body itself, in its own words.
function paperErrorOf(e: unknown): string {
  if (errorTypeOf(e)?.startsWith('paper_')) {
    const message = messageOf(e);
    return message === FALLBACK_ERROR ? PAPER_ERROR : message;
  }
  return statusOf(e) === 413 ? PAPER_TOO_LARGE : PAPER_ERROR;
}

const entriesIn = (progress: TurnProgress | undefined) =>
  progress ? progress.cells.length + progress.updates.length : 0;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

/**
 * One researcher's chat: the thread, the in-flight turn, and the undo of what a reply changed.
 * The thread is kept in the tab's session storage so a refresh resumes it; `reset()` starts a
 * new conversation. The assistant's prose (reply text, notice, error text) is never stored: a
 * refresh fetches each reply back from the service by its requestId. Only the validated query and
 * facets of a reply and its flags are kept, and the attached paper's id, file name and page count.
 */
export class ChatSession {
  messages = $state<ChatMessage[]>([]);
  pending = $state(false);
  /** The turn's own request gave up and the stored reply is being fetched by its requestId. */
  recovering = $state(false);
  /** What the turn being answered has done so far; undefined when nothing is known, or no turn is. */
  progress = $state<TurnProgress | undefined>();
  /** The conversation's paper; every message names it. */
  paper = $state<AttachedPaper | undefined>();
  /** Why the last file could not be attached. */
  paperError = $state<string | undefined>();
  attaching = $state(false);
  open = $state(false);
  /** The chat has the page to itself, rather than a panel above the search. */
  workspace = $state(false);
  /** What a reply brought that the small panel only sums up, until the workspace is opened. */
  newResults = $state<NewResults | undefined>();
  /** Called after a reply or an undo has changed the screen, with the parts that were set. */
  onapply: ((parts: Partial<ScreenState>) => void) | undefined;

  // Bumped when the screen changes, so undo state derived from the live screen re-evaluates.
  #screenVersion = $state(0);
  #conversationId: string | null = null;
  /** The `openAccess` the conversation was asked with; one conversation never has both. */
  #openAccess: boolean | undefined;
  // Bumped by reset(), so a turn from the old conversation can tell it must not touch the new one.
  #epoch = 0;
  /** When the thread last had contact with the service; the save's age counts from here. */
  #savedAt = 0;
  #controller: AbortController | undefined;
  #upload: AbortController | undefined;
  /** The turn being asked, and the last one the researcher stopped waiting on (same conversation). */
  #sent: { requestId: string; content: Omit<ChatRequest, 'requestId'> } | undefined;
  #stopped: { requestId: string; content: Omit<ChatRequest, 'requestId'> } | undefined;
  #deps: ChatDeps;

  constructor(deps: ChatDeps) {
    this.#deps = deps;
  }

  /**
   * A reply's change can be undone while the parts it changed are as the reply left them, and redone
   * while they are as the reply found them. Any other edit to those parts, by the researcher or a
   * later reply, locks it; edits to the rest of the screen are the researcher's own.
   */
  undoState(id: string): UndoState {
    void this.#screenVersion;
    const reply = this.messages.find((m) => m.id === id && m.role === 'assistant');
    if (!reply?.before || !reply.after || !reply.changed) return 'locked';
    const now = this.#deps.readScreen();
    if (reply.undone) return sameParts(now, reply.before, reply.changed) ? 'redo' : 'locked';
    return sameParts(now, reply.after, reply.changed) ? 'undo' : 'locked';
  }

  /** Follows the researcher's screen while the panel is showing; returns the stop. */
  watch(): () => void {
    return this.#deps.watch?.(() => this.#screenVersion++) ?? (() => {});
  }

  setOpen(open: boolean): void {
    this.open = open;
    if (!open) this.workspace = false;
    this.#persist(false);
  }

  openWorkspace(): void {
    this.workspace = true;
    this.newResults = undefined;
  }

  closeWorkspace(): void {
    this.workspace = false;
  }

  /**
   * Starts over when the conversation is from the other kind of page, so counts from Explore are not
   * repeated on Discover, or the reverse. Works before `restore()` too.
   */
  enterPage(openAccess: boolean): void {
    const saved = this.messages.length ? undefined : this.#deps.store?.load();
    const from = saved ? saved.openAccess : this.#openAccess;
    if (from === undefined || from === openAccess) return;
    if (saved) this.open = saved.open;
    this.reset();
  }

  /**
   * Brings back the saved thread. Called once the page is up rather than on construction, so the
   * first render matches the server's. A turn that was still being answered is fetched by its
   * requestId, which the service keeps for as long as it keeps the conversation.
   */
  async restore(): Promise<void> {
    if (this.messages.length || this.pending || this.paper || this.attaching) return;
    const saved = this.#deps.store?.load();
    if (!saved) return;
    this.#conversationId = saved.conversationId;
    this.#openAccess = saved.openAccess;
    // Through the same filter as a save, so what an older save kept is not shown or saved again.
    this.messages = saved.messages.map(forStorage);
    this.open = saved.open;
    this.paper = saved.paper;
    this.#savedAt = saved.savedAt;
    for (const m of this.messages) if (m.role === 'assistant' && !m.failed) m.loading = true;

    const epoch = this.#epoch;
    const refilled = await this.#refill();
    if (epoch !== this.#epoch) return;

    const last = this.messages.at(-1);
    if (!refilled && last?.role === 'user') last.stopped = true;
    // Rewrites an older save without what it kept; a refresh keeps the save's age.
    this.#persist(false);
    if (last?.role === 'user' && !last.stopped) {
      await this.#run(last.id, (signal) => this.#recover(last.id, signal));
    }
  }

  // Replies are saved without their text or notice; this fetches them back, and the chat waits (as
  // for any turn) until they are all in. Only a 404 marks a reply unavailable for good. A reply that
  // could not be fetched (offline, stopped) is not saved as failed, so the next refresh tries it
  // again. False when stopped.
  async #refill(): Promise<boolean> {
    const replies = this.messages.filter((m) => m.role === 'assistant' && !m.failed);
    if (!replies.length) return true;
    const controller = new AbortController();
    this.#controller = controller;
    this.pending = true;
    try {
      await Promise.all(
        replies.map(async (reply) => {
          try {
            const result = await this.#fetchReply(reply.id, controller.signal);
            if (result) {
              reply.text = result.response;
              if (result.notice) reply.notice = result.notice;
              else delete reply.notice;
              if (result.cells?.length) reply.cells = result.cells;
              else delete reply.cells;
              if (result.cohortLoads?.length) reply.cohortLoads = result.cohortLoads;
              else delete reply.cohortLoads;
              if (result.updates?.length) reply.updates = result.updates;
              else delete reply.updates;
              if (result.unfinished) reply.unfinished = true;
              else delete reply.unfinished;
              if (isReportState(result.report)) reply.report = result.report;
              else delete reply.report;
            } else {
              reply.text = REPLY_NOT_LOADED;
              reply.unloaded = true;
            }
          } catch (e) {
            if (statusOf(e) === 404 && !controller.signal.aborted) {
              reply.text = REPLY_UNAVAILABLE;
              reply.failed = true;
              for (const key of [
                'notice',
                'cells',
                'cohortLoads',
                'updates',
                'unfinished',
                'report',
                'changed',
                'before',
                'after',
                'undone',
                'applyFailed',
              ] as const) {
                delete reply[key];
              }
            } else {
              reply.text = REPLY_NOT_LOADED;
              reply.unloaded = true;
            }
          } finally {
            delete reply.loading;
          }
        }),
      );
      return !controller.signal.aborted;
    } finally {
      if (this.#controller === controller) {
        this.pending = false;
        this.#controller = undefined;
      }
    }
  }

  // One fetch of a saved reply, with the patience a turn gets and one more try after a transient
  // failure, so a blip does not turn a whole thread into errors and a hung request cannot hold it.
  async #fetchReply(requestId: string, signal: AbortSignal): Promise<ChatResponse | undefined> {
    const { patienceMs = 60_000, pollMs = 2_000 } = this.#deps;
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      try {
        return await this.#fetchWithin(requestId, signal, patienceMs);
      } catch (e) {
        if (signal.aborted || attempt >= 1 || !isTransient(e)) throw e;
      }
      await sleep(pollMs, signal);
    }
  }

  // One fetch that is given up on after `ms` (as a transient failure) or when `signal` aborts.
  async #fetchWithin(
    requestId: string,
    signal: AbortSignal,
    ms: number,
    onprogress?: (progress: TurnProgress) => void,
  ): Promise<ChatResponse | undefined> {
    const bound = new AbortController();
    const relay = () => bound.abort(signal.reason);
    signal.addEventListener('abort', relay, { once: true });
    const timer = setTimeout(() => bound.abort(new DOMException('patience', 'TimeoutError')), ms);
    // A fetch that was given up on may still report, by when the turn can be over.
    const report =
      onprogress &&
      ((progress: TurnProgress) => {
        if (!bound.signal.aborted) onprogress(progress);
      });
    try {
      return await this.#deps.fetchResult(requestId, bound.signal, report);
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', relay);
    }
  }

  get conversationId(): string | null {
    return this.#conversationId;
  }

  /** Whether a reply in the thread has cells whose session is still open. */
  get workbenchOpen(): boolean {
    return this.messages.some((m) => m.cells?.length && !m.sessionClosed);
  }

  /** Whether the open session's analysis can have a draft report, as the last reply said. */
  get reportState(): ReportState | undefined {
    if (!this.workbenchOpen) return undefined;
    return this.messages.findLast((m) => m.role === 'assistant' && !m.failed)?.report;
  }

  /** Whether every reply that ran code belongs to a session the researcher closed. */
  get workbenchClosed(): boolean {
    const ran = this.messages.filter((m) => m.cells?.length || m.sessionClosed);
    return ran.length > 0 && ran.every((m) => m.sessionClosed);
  }

  /**
   * Marks the replies so far only, so a later turn that runs code starts a new session. The service
   * drops the paper with the session.
   */
  markWorkbenchClosed(): void {
    this.#dropPaper();
    this.newResults = undefined;
    for (const m of this.messages) if (m.cells?.length) m.sessionClosed = true;
    this.#persist(false);
  }

  /** Attaches a PDF to the conversation, starting one if there is none. Failing sets `paperError`. */
  async attachPaper(file: File): Promise<void> {
    const upload = this.#deps.uploadPaper;
    if (!upload || this.pending || this.attaching) return;
    this.paperError = undefined;
    if (this.paper) this.paperError = PAPER_ALREADY_ATTACHED;
    else if (!isPdf(file)) this.paperError = PAPER_NOT_PDF;
    else if (file.size > PAPER_MAX_BYTES) this.paperError = PAPER_TOO_LARGE;
    if (this.paperError) return;

    const controller = new AbortController();
    this.#upload = controller;
    this.attaching = true;
    this.#conversationId ??= this.#deps.newId();
    const conversationId = this.#conversationId;
    this.#openAccess = this.#deps.openAccess?.();
    // Aborted when the paper is no longer wanted here: a reset, or the session closed.
    const { signal } = controller;
    try {
      const { paperId, ...read } = await upload(file, conversationId, signal);
      if (signal.aborted) return;
      this.paper = { id: paperId, name: file.name, ...read };
      this.#persist();
      this.#deps.log?.('chat.paper.attach', { conversationId, pages: read.pages });
    } catch (e) {
      if (signal.aborted) return;
      this.paperError = paperErrorOf(e);
      // The service may have kept the paper although its answer was lost, and then refuses another
      // in the same conversation. With nothing said yet, the next try can start a new one.
      if (!this.messages.length) this.#conversationId = null;
      this.#deps.log?.('chat.paper.error', { status: statusOf(e), errorType: errorTypeOf(e) });
    } finally {
      if (this.#upload === controller) {
        this.attaching = false;
        this.#upload = undefined;
      }
    }
  }

  #dropPaper(): void {
    this.#upload?.abort();
    this.#upload = undefined;
    this.attaching = false;
    this.paper = undefined;
    this.paperError = undefined;
  }

  async send(text: string): Promise<void> {
    const message = text.trim();
    if (!message || this.pending || this.attaching) return;

    let requestId = this.#deps.newId();
    this.#conversationId ??= this.#deps.newId();
    const conversationId = this.#conversationId;
    const content = {
      message,
      conversationId,
      openAccess: this.#deps.openAccess?.(),
      ...this.#deps.readScreen(),
      ...(this.paper ? { paperId: this.paper.id } : {}),
    };
    this.paperError = undefined;
    // Stop leaves the turn running on the service, which treats the same content under a new
    // requestId as a duplicate of it and has nothing stored under the new id. Sending it again as
    // the same turn picks up the stored reply or the one still being made.
    const stopped = this.#stopped;
    this.#stopped = undefined;
    this.#openAccess = content.openAccess;
    const resumed = stopped && JSON.stringify(stopped.content) === JSON.stringify(content);
    if (resumed) {
      requestId = stopped.requestId;
      this.messages = this.messages.filter((m) => !(m.id === requestId && m.role === 'user'));
    }
    this.messages.push({ id: requestId, role: 'user', text: message });
    // Saved so a refresh can recover the turn, but nothing has reached the service yet.
    this.#persist(false);
    this.#deps.log?.('chat.send', { requestId, conversationId });

    this.#sent = { requestId, content };
    await this.#run(requestId, (signal) => this.#ask({ ...content, requestId }, signal));
  }

  /** Stops waiting for the reply. The service still finishes the turn and keeps its result. */
  stop(): void {
    this.#controller?.abort();
  }

  /** Puts the screen back as it was before a reply changed it. */
  async undo(id: string): Promise<void> {
    if (this.undoState(id) !== 'undo') return;
    const reply = this.messages.find((m) => m.id === id && m.role === 'assistant');
    if (!reply?.before || !reply.changed) return;
    const parts = pickParts(reply.before, reply.changed);
    if (!(await this.#reapply(reply, parts, 'undo', 'chat.undo.error'))) return;
    reply.undone = true;
    this.#persist(false);
    this.#deps.log?.('chat.undo', { requestId: id });
  }

  /** Puts a reply's change back after it was undone. */
  async redo(id: string): Promise<void> {
    if (this.undoState(id) !== 'redo') return;
    const reply = this.messages.find((m) => m.id === id && m.role === 'assistant');
    if (!reply?.after || !reply.changed) return;
    const parts = pickParts(reply.after, reply.changed);
    if (!(await this.#reapply(reply, parts, 'redo', 'chat.redo.error'))) return;
    reply.undone = false;
    this.#persist(false);
    this.#deps.log?.('chat.redo', { requestId: id });
  }

  // Puts back only the parts the reply changed, so the researcher's other edits stay. The concept
  // lookup takes a moment; if the screen moved on or the chat was reset meanwhile (the reply is no
  // longer in the state it was asked in), nothing is written and the reply is left as it was.
  // False when nothing was set, or when the screen could not be set (a concept that was selected
  // can no longer be found, say); the reply then says so.
  async #reapply(
    reply: ChatMessage,
    parts: Partial<ScreenState>,
    expected: UndoState,
    errorAction: string,
  ): Promise<boolean> {
    let declined = false;
    const stillWanted = () => !(declined = this.undoState(reply.id) !== expected);
    try {
      await this.#deps.applyScreen(parts, stillWanted);
      if (declined) return false;
    } catch (e) {
      console.error('Could not put the screen back', e);
      this.#deps.log?.(errorAction, { requestId: reply.id });
      reply.applyFailed = true;
      return false;
    }
    reply.applyFailed = false;
    this.onapply?.(parts);
    return true;
  }

  reset(): void {
    const hadConversation = this.messages.length > 0 || !!this.paper;
    this.#epoch++;
    this.#stopped = undefined;
    this.stop();
    // The aborted turn's cleanup runs later; don't make the next message wait for it.
    this.pending = false;
    this.recovering = false;
    this.progress = undefined;
    this.newResults = undefined;
    this.#dropPaper();
    this.messages = [];
    this.#conversationId = null;
    this.#openAccess = undefined;
    this.#persist();
    // On logout the token is already gone, so a log request for an empty chat would only fail.
    if (hadConversation) this.#deps.log?.('chat.reset');
  }

  async #run(
    requestId: string,
    produce: (signal: AbortSignal) => Promise<ChatResponse>,
  ): Promise<void> {
    const controller = new AbortController();
    const epoch = this.#epoch;
    this.#controller = controller;
    this.pending = true;
    // Whether the service answered, even with an error: only then does its conversation live on.
    let contacted = false;

    try {
      const response = await produce(controller.signal);
      contacted = true;
      // Stop wins over a reply that arrived in the same moment. Once the changes are being applied
      // it is too late: the screen is set, so the reply is shown with its undo.
      controller.signal.throwIfAborted();
      await this.#accept(requestId, response, epoch);
    } catch (e) {
      if (epoch !== this.#epoch) return;
      if (controller.signal.aborted) {
        const sent = this.messages.findLast((m) => m.id === requestId && m.role === 'user');
        if (sent) sent.stopped = true;
        if (this.#sent?.requestId === requestId) this.#stopped = this.#sent;
        this.#deps.log?.('chat.stop', { requestId });
      } else {
        contacted = statusOf(e) !== undefined;
        const timedOut = e instanceof TurnTimedOut;
        this.#deps.log?.('chat.error', { requestId, status: statusOf(e), timedOut });
        // Forgotten here too, so it can be attached again.
        if (isPaperGone(e)) this.#dropPaper();
        const text = isPaperGone(e) ? PAPER_GONE_ERROR : timedOut ? TIMEOUT_ERROR : messageOf(e);
        this.messages.push({ id: requestId, role: 'assistant', text, failed: true });
      }
    } finally {
      // After a reset a newer turn may own these.
      if (this.#controller === controller) {
        this.pending = false;
        this.recovering = false;
        this.progress = undefined;
        this.#controller = undefined;
      }
      this.#persist(contacted && epoch === this.#epoch);
    }
  }

  async #accept(requestId: string, response: ChatResponse, epoch: number): Promise<void> {
    if (epoch !== this.#epoch) return;
    const current = this.#deps.readScreen();
    const changes = changedParts(response, current);
    const reply: ChatMessage = { id: requestId, role: 'assistant', text: response.response };
    if (response.notice) reply.notice = response.notice;
    if (response.cells?.length) reply.cells = response.cells;
    if (response.cohortLoads?.length) reply.cohortLoads = response.cohortLoads;
    if (response.updates?.length) reply.updates = response.updates;
    if (response.unfinished) reply.unfinished = true;
    if (isReportState(response.report)) reply.report = response.report;
    this.#deps.log?.('chat.response', { requestId, changed: partsOf(changes) });

    if (partsOf(changes).length) {
      // The concept lookup is slow enough for a reset to land first (the new conversation's screen is
      // not the one these changes were made for) or for the researcher to edit the parts about to be
      // replaced (their edit, and the `before` undo would restore, must not be lost): either way
      // nothing is written.
      const changed = partsOf(changes);
      let edited = false;
      const stillWanted = () =>
        epoch === this.#epoch && !(edited = !sameParts(this.#deps.readScreen(), current, changed));
      try {
        await this.#deps.applyScreen(changes, stillWanted);
        if (epoch !== this.#epoch) return;
        if (edited) {
          reply.applyFailed = true;
          this.#show(reply);
          return;
        }
        this.onapply?.(changes);
        reply.changed = partsOf(changes);
        reply.before = current;
        reply.after = this.#deps.readScreen();
      } catch (e) {
        console.error('Could not apply the assistant’s changes', e);
        if (epoch !== this.#epoch) return;
        reply.applyFailed = true;
        // Only the parts that were set before the failure can be taken back; none when it failed
        // while preparing, whatever the researcher has changed meanwhile.
        const committed = (e as { committed?: ScreenPart[] }).committed ?? [];
        if (committed.length) {
          reply.changed = committed;
          reply.before = current;
          reply.after = this.#deps.readScreen();
        }
      }
    }
    this.#show(reply);
  }

  #show(reply: ChatMessage): void {
    this.messages.push(reply);
    if (!this.workspace) this.newResults = resultsIn(reply) ?? this.newResults;
  }

  // A closed, empty chat has nothing worth keeping.
  // Only contact with the service moves the save's age: opening the panel or a refresh does not
  // keep a thread alive past the conversation the service holds for it.
  #persist(touch = true): void {
    if (touch || !this.#savedAt) this.#savedAt = Date.now();
    const store = this.#deps.store;
    if (!store) return;
    if (!this.open && !this.messages.length && !this.paper) {
      store.clear();
      return;
    }
    store.save({
      conversationId: this.#conversationId,
      messages: $state.snapshot(this.messages).map(forStorage),
      open: this.open,
      savedAt: this.#savedAt,
      openAccess: this.#openAccess,
      ...(this.paper ? { paper: $state.snapshot(this.paper) } : {}),
    });
  }

  // A slow or dropped request is not a lost one: the service keeps each turn's reply under its
  // requestId, so after the patience window the reply is fetched instead of the turn re-sent.
  async #ask(request: ChatRequest, signal: AbortSignal): Promise<ChatResponse> {
    const { patienceMs = 60_000 } = this.#deps;
    const attempt = new AbortController();
    const following = new AbortController();
    const relay = () => {
      attempt.abort(signal.reason);
      following.abort(signal.reason);
    };
    signal.addEventListener('abort', relay, { once: true });
    const timer = setTimeout(
      () => attempt.abort(new DOMException('patience', 'TimeoutError')),
      patienceMs,
    );
    if (this.#deps.followProgress?.()) void this.#follow(request.requestId, following.signal);
    try {
      return await this.#deps.send(request, attempt.signal);
    } catch (e) {
      if (signal.aborted || !isTransient(e)) throw e;
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', relay);
      following.abort();
    }
    return await this.#recover(request.requestId, signal);
  }

  // Shows what the turn has done while its own request is outstanding. The request is what answers
  // the turn, so nothing here can fail it: an early poll gets a 404 before the service has the turn.
  async #follow(requestId: string, signal: AbortSignal): Promise<void> {
    const { patienceMs = 60_000, pollMs = 2_000 } = this.#deps;
    while (!signal.aborted) {
      try {
        await sleep(pollMs, signal);
        const reply = await this.#fetchWithin(requestId, signal, patienceMs, (progress) => {
          this.progress = progress;
        });
        // Finished, so there is no more progress; the request is about to return the same reply.
        if (reply) return;
      } catch {
        // The next poll may do better.
      }
    }
  }

  async #recover(requestId: string, signal: AbortSignal): Promise<ChatResponse> {
    // About 5 minutes in all with the patience window: a turn can include authorized counts, which the
    // service waits up to 130s for each, and the stored reply is kept far longer than this.
    const { patienceMs = 60_000, pollMs = 2_000, maxPolls = 120 } = this.#deps;
    // The polls are bounded in time as well as in number: a GET that never returns is cut off at
    // the deadline, so the turn ends in a timeout rather than holding the composer until Stop.
    const patience = () => ({
      polls: maxPolls,
      deadline: Date.now() + pollMs * maxPolls + patienceMs,
    });
    let left = patience();
    // A turn that starts a cell or sends an update is not stuck, so the wait starts over. The service
    // limits both per turn, so this ends.
    const onprogress = (progress: TurnProgress) => {
      if (entriesIn(progress) > entriesIn(this.progress)) left = patience();
      this.progress = progress;
    };
    this.recovering = true;
    while (left.polls-- > 0) {
      await sleep(pollMs, signal);
      const remaining = left.deadline - Date.now();
      if (remaining <= 0) break;
      try {
        const result = await this.#fetchWithin(
          requestId,
          signal,
          Math.min(patienceMs, remaining),
          onprogress,
        );
        if (result) return result;
      } catch (e) {
        // One bad poll is not a lost reply; the next may find it.
        if (signal.aborted || !isTransient(e)) throw e;
      }
    }
    throw new TurnTimedOut();
  }
}
