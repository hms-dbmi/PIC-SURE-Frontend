import { request } from '#lib/api/client.ts';
import { Picsure } from '#lib/api/paths.ts';
import type { ChatRequest, ChatResponse } from './model/types.ts';

const CHAT = Picsure.Chat;

const isOptional = (value: unknown, ok: (v: unknown) => boolean) =>
  value === undefined || value === null || ok(value);

export function isChatResponse(body: unknown): body is ChatResponse {
  if (!body || typeof body !== 'object') return false;
  const r = body as Record<string, unknown>;
  return (
    typeof r.response === 'string' &&
    isOptional(r.search, (v) => typeof v === 'string') &&
    isOptional(r.notice, (v) => typeof v === 'string') &&
    isOptional(r.unfinished, (v) => typeof v === 'boolean') &&
    isOptional(
      r.facets,
      (v) =>
        Array.isArray(v) &&
        v.every(
          (f) =>
            f &&
            typeof f === 'object' &&
            typeof f.category === 'string' &&
            typeof f.name === 'string',
        ),
    ) &&
    isOptional(r.query, (v) => typeof v === 'object' && !Array.isArray(v))
  );
}

function asResponse(body: unknown): ChatResponse {
  if (isChatResponse(body)) return body;
  throw new Error('Unexpected chat response');
}

export async function sendChat(
  chatRequest: ChatRequest,
  signal?: AbortSignal,
): Promise<ChatResponse> {
  return asResponse(
    await request(CHAT, { method: 'POST', body: chatRequest, auth: 'open', signal }),
  );
}

/** The reply to an earlier turn; undefined while it is still being answered (202). */
export async function fetchChatResult(
  requestId: string,
  signal?: AbortSignal,
): Promise<ChatResponse | undefined> {
  const body = await request(`${CHAT}/${encodeURIComponent(requestId)}`, {
    auth: 'open',
    signal,
  });
  return body ? asResponse(body) : undefined;
}
