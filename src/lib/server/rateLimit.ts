interface Bucket {
  tokens: number;
  updatedAt: number;
}

export interface LimiterOptions {
  perSecond: number;
  burst: number;
  /** Buckets kept at once; the least recently used is dropped past this. */
  maxKeys?: number;
}

/**
 * Token buckets keyed by caller: each key starts with `burst` tokens and refills at `perSecond`.
 * Returns a function that spends one token for the key and says whether there was one to spend.
 */
export function createLimiter({ perSecond, burst, maxKeys = 10_000 }: LimiterOptions) {
  const buckets = new Map<string, Bucket>();
  return (key: string): boolean => {
    const now = Date.now();
    let bucket = buckets.get(key);
    if (bucket) {
      // Re-inserted below, so the Map's first key is always the least recently used.
      buckets.delete(key);
      // A wall clock set back must not take tokens away.
      const refill = (Math.max(0, now - bucket.updatedAt) / 1000) * perSecond;
      bucket = { tokens: Math.min(burst, bucket.tokens + refill), updatedAt: now };
    } else {
      bucket = { tokens: burst, updatedAt: now };
      const oldest = buckets.keys().next();
      if (buckets.size >= maxKeys && !oldest.done) buckets.delete(oldest.value);
    }
    const allowed = bucket.tokens >= 1;
    if (allowed) bucket.tokens -= 1;
    buckets.set(key, bucket);
    return allowed;
  };
}
