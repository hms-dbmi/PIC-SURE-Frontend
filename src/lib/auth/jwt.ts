// No imports, so the browser and the server's /api/v1/log proxy can both read tokens with it.

/**
 * The claims of a JWT, read without verifying the signature. Segments are unpadded base64url over
 * UTF-8: atob accepts the missing padding but not `-` or `_`, and returns one character per byte,
 * hence the alphabet translation and the TextDecoder.
 * Throws if the payload is missing or isn't base64url-encoded JSON.
 */
export function decodeJwtPayload(token: string): unknown {
  const payload = token.split('.')[1];
  if (!payload) throw new Error('Token has no payload.');
  const binary = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** The payload's `exp` claim in epoch milliseconds, or `undefined` when it has no finite one. */
export function payloadExpiration(payload: unknown): number | undefined {
  if (typeof payload !== 'object' || payload === null || !('exp' in payload)) return undefined;
  const { exp } = payload;
  if (typeof exp !== 'number') return undefined;
  const milliseconds = exp * 1000;
  return Number.isFinite(milliseconds) ? milliseconds : undefined;
}
