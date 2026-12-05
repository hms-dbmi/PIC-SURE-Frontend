interface Bucket {
  tokens: number;
  updatedAt: number;
}

export interface LimiterOptions {
  perSecond: number;
  burst: number;
  maxKeys?: number;
}

/**
 * Token buckets keyed by caller: each key starts with `burst` tokens and refills at `perSecond`.
 * Returns a function that spends one token for the key and says whether there was one to spend.
 * At most `maxKeys` buckets are kept; past that the least recently used is dropped. A wall clock
 * set back never takes tokens away.
 */
export function createLimiter({ perSecond, burst, maxKeys = 10_000 }: LimiterOptions) {
  const buckets = new Map<string, Bucket>();
  return (key: string): boolean => {
    const now = Date.now();
    let bucket = buckets.get(key);
    if (bucket) {
      buckets.delete(key);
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
