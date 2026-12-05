import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createLimiter } from './rateLimit.ts';

function take(limit: (key: string) => boolean, key: string, times: number) {
  return Array.from({ length: times }, () => limit(key)).filter(Boolean).length;
}

describe('createLimiter', () => {
  beforeEach(() => vi.useFakeTimers({ now: 0 }));
  afterEach(() => vi.useRealTimers());

  it('allows a burst, then refills at the rate', () => {
    const limit = createLimiter({ perSecond: 2, burst: 5 });

    expect(take(limit, 'a', 10)).toBe(5);

    vi.advanceTimersByTime(499);
    expect(limit('a')).toBe(false);
    vi.advanceTimersByTime(1);
    expect(limit('a')).toBe(true);
    expect(limit('a')).toBe(false);
  });

  it('refills no further than the burst', () => {
    const limit = createLimiter({ perSecond: 2, burst: 5 });
    limit('a');

    vi.advanceTimersByTime(60_000);

    expect(take(limit, 'a', 10)).toBe(5);
  });

  it('takes no tokens away when the clock is set back', () => {
    const limit = createLimiter({ perSecond: 2, burst: 5 });
    limit('a');

    vi.setSystemTime(Date.now() - 60_000);

    expect(take(limit, 'a', 10)).toBe(4);
  });

  it('keeps a bucket per key', () => {
    const limit = createLimiter({ perSecond: 1, burst: 2 });

    expect(take(limit, 'a', 3)).toBe(2);
    expect(take(limit, 'b', 3)).toBe(2);
  });

  it('drops the least recently used bucket past maxKeys', () => {
    const limit = createLimiter({ perSecond: 1, burst: 1, maxKeys: 2 });
    limit('a');
    limit('b');
    limit('a'); // a is now the most recently used
    limit('c'); // evicts b

    expect(limit('a')).toBe(false);
    expect(limit('b')).toBe(true); // a new, full bucket; evicts c
    expect(limit('a')).toBe(false);
  });
});
