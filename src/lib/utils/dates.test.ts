import { expect, it } from 'vitest';

import { formatDate } from '#lib/utils/dates.ts';

it('reads as day, month and year, or nothing without a time', () => {
  expect(formatDate(new Date(2026, 11, 7, 12).getTime())).toBe('7 December 2026');
  expect(formatDate(NaN)).toBe('');
});
