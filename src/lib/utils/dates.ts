const longDate = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long' });

/** "7 December 2026" in local time, or '' for a time that isn't a date. */
export function formatDate(epochMs: number): string {
  return Number.isFinite(epochMs) ? longDate.format(epochMs) : '';
}
