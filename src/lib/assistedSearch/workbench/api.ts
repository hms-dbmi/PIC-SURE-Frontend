import { request } from '#lib/api/client.ts';
import { Picsure } from '#lib/api/paths.ts';
import type { ChatRequest, ChatResponse } from '../model/types.ts';
import { isChatResponse } from '../api.ts';
import type { CellItem, PaperUpload, TurnProgress } from './types.ts';

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isCount = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0;

const isOutcome = (v: unknown) => ['SUCCEEDED', 'ERRORED', 'TIMED_OUT'].includes(v as string);
const isAbsent = (v: unknown) => v === undefined || v === null;

const isChange = (v: unknown) =>
  v === undefined ||
  v === null ||
  (isObject(v) && (v.kind === 'dropped' || (v.kind === 'replaced' && isString(v.by))));

const isCell = (v: unknown) =>
  isObject(v) &&
  isString(v.cellId) &&
  v.language === 'python' &&
  isString(v.code) &&
  isOutcome(v.outcome) &&
  (v.viewRef === undefined || v.viewRef === null || isString(v.viewRef)) &&
  isChange(v.change);

const isProgressCell = (v: unknown) =>
  isObject(v) &&
  (isAbsent(v.cellId) || isString(v.cellId)) &&
  v.language === 'python' &&
  isString(v.code) &&
  (v.status === 'running' || v.status === 'done') &&
  (isAbsent(v.outcome) || isOutcome(v.outcome)) &&
  (isAbsent(v.viewRef) || isString(v.viewRef));

const isUpdate = (v: unknown) => isObject(v) && isString(v.text);

const isProgress = (v: unknown): v is TurnProgress =>
  isObject(v) &&
  Array.isArray(v.cells) &&
  v.cells.every(isProgressCell) &&
  Array.isArray(v.updates) &&
  v.updates.every(isUpdate);

const isCohortLoad = (v: unknown) => isObject(v) && isCount(v.rows) && isCount(v.columns);

const isList = (v: unknown, ok: (item: unknown) => boolean) =>
  v === undefined || v === null || (Array.isArray(v) && v.every(ok));

function asResponse(body: unknown): ChatResponse {
  if (isChatResponse(body)) {
    const r = body as Record<string, unknown>;
    if (
      isList(r.cells, isCell) &&
      isList(r.cohortLoads, isCohortLoad) &&
      isList(r.updates, isUpdate)
    ) {
      return body;
    }
  }
  throw new Error('Unexpected chat response');
}

export async function sendWorkbenchChat(
  chatRequest: ChatRequest,
  signal?: AbortSignal,
): Promise<ChatResponse> {
  return asResponse(
    await request(Picsure.WorkbenchChat, {
      method: 'POST',
      body: chatRequest,
      auth: 'user',
      signal,
    }),
  );
}

/**
 * The reply to an earlier workbench turn; undefined while it is still being answered (202). The 202
 * may carry what the turn has done so far, which goes to `onprogress`; a malformed one is ignored.
 */
export async function fetchWorkbenchResult(
  requestId: string,
  signal?: AbortSignal,
  onprogress?: (progress: TurnProgress) => void,
): Promise<ChatResponse | undefined> {
  const body = await request(`${Picsure.WorkbenchChat}/${encodeURIComponent(requestId)}`, {
    auth: 'user',
    signal,
  });
  // `request` does not give the status, but every reply has a `response` and progress never does.
  if (isObject(body) && 'response' in body) return asResponse(body);
  if (isProgress(body)) onprogress?.(body);
  return undefined;
}

const isColumn = (v: unknown) => isObject(v) && isString(v.name);

function isItem(v: unknown): v is CellItem {
  if (!isObject(v)) return false;
  switch (v.kind) {
    case 'text':
      return isString(v.text) && (isAbsent(v.stream) || isString(v.stream));
    case 'table':
      return (
        Array.isArray(v.columns) &&
        v.columns.every(isColumn) &&
        Array.isArray(v.rows) &&
        v.rows.every((row) => Array.isArray(row)) &&
        isCount(v.totalRows) &&
        typeof v.truncated === 'boolean'
      );
    case 'figure':
      return isString(v.png) && (v.alt === undefined || isString(v.alt));
    case 'error':
      return (
        isString(v.ename) &&
        isString(v.evalue) &&
        Array.isArray(v.traceback) &&
        v.traceback.every(isString)
      );
    case 'withheld':
      return isString(v.reason);
    default:
      return false;
  }
}

/** Rejects with an `ApiError`; a 404 once the view is gone or the session has closed. */
export async function fetchView(viewRef: string, signal?: AbortSignal): Promise<CellItem[]> {
  const body = await request(`${Picsure.WorkbenchView}/${encodeURIComponent(viewRef)}`, {
    auth: 'user',
    signal,
  });
  if (isObject(body) && Array.isArray(body.items) && body.items.every(isItem)) return body.items;
  throw new Error('Unexpected view');
}

/** `report` is the draft report, a notebook that holds results; the others hold code only. */
export type DownloadFormat = 'ipynb' | 'py' | 'report';

/** `octet-stream`, so `request` returns bytes. 404: conversation gone; 422: nothing to download, with a message. */
export async function downloadCode(
  conversationId: string,
  format: DownloadFormat,
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  const body = await request(Picsure.WorkbenchDownload, {
    query: { conversationId, format },
    auth: 'user',
    signal,
  });
  if (body instanceof ArrayBuffer) return body;
  throw new Error('Unexpected download');
}

/**
 * Attaches a paper to a conversation. The file's name is not sent. Rejects with an `ApiError`; a
 * refusal's `errorType` starts with `paper_` and its message is for the researcher.
 */
export async function uploadPaper(
  file: File,
  conversationId: string,
  signal?: AbortSignal,
): Promise<PaperUpload> {
  const body = await request(Picsure.WorkbenchPaper, {
    method: 'POST',
    query: { conversationId },
    headers: { 'Content-Type': 'application/pdf' },
    body: file,
    auth: 'user',
    signal,
  });
  if (isObject(body) && isString(body.paperId) && isCount(body.pages)) {
    return {
      paperId: body.paperId,
      pages: body.pages,
      ...(body.figuresReadable === true ? { figuresReadable: true } : {}),
    };
  }
  throw new Error('Unexpected paper');
}

export async function closeWorkbenchSession(signal?: AbortSignal): Promise<void> {
  await request(Picsure.WorkbenchSession, { method: 'DELETE', auth: 'user', signal });
}
