/** A fixed UUID for the nth sample of a kind, so tests and the mock server agree on it. */
export const sampleId = (kind: number, n: number) =>
  `${String(kind).repeat(8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const DAY = 24 * 60 * 60 * 1000;
