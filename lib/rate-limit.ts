type Bucket = { hits: number[] };

const globalStore = globalThis as unknown as {
  __careerosRateLimits?: Map<string, Bucket>;
};
const store = globalStore.__careerosRateLimits ?? new Map<string, Bucket>();
globalStore.__careerosRateLimits = store;

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  resetAt: number;
};

/**
 * Small in-memory sliding window. Serverless instances are ephemeral, so this
 * is one layer of defence, not a replacement for a shared rate limiter.
 */
export function checkRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): RateLimitResult {
  const cutoff = now - windowMs;
  const bucket = store.get(key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((timestamp) => timestamp > cutoff);

  if (bucket.hits.length >= limit) {
    const resetAt = bucket.hits[0] + windowMs;
    store.set(key, bucket);
    return { allowed: false, remaining: 0, resetAt };
  }

  bucket.hits.push(now);
  store.set(key, bucket);

  if (store.size > 10_000) {
    for (const [storedKey, stored] of store) {
      if (stored.hits.every((timestamp) => timestamp <= cutoff)) store.delete(storedKey);
    }
  }

  return {
    allowed: true,
    remaining: Math.max(0, limit - bucket.hits.length),
    resetAt: bucket.hits[0] + windowMs,
  };
}

export function resetRateLimits(): void {
  store.clear();
}
