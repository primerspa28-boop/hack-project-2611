/**
 * Bounded in-memory sliding-window rate limiter with LRU eviction to prevent heap growth.
 */

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  limit: number;
  retryAfterSeconds: number;
  resetAt: number;
}

export interface RateLimitOptions {
  maxRequests?: number;
  windowMs?: number;
  maxEntries?: number;
  now?: number;
}

const DEFAULT_MAX_REQUESTS = 15;
const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_ENTRIES = 1000;

const rateLimitStore = new Map<string, number[]>();

function evictOverflowEntries(windowStart: number, maxEntries: number): void {
  for (const [key, timestamps] of rateLimitStore.entries()) {
    const latest = timestamps[timestamps.length - 1];
    if (latest === undefined || latest <= windowStart) {
      rateLimitStore.delete(key);
    }
  }

  while (rateLimitStore.size >= maxEntries && rateLimitStore.size > 0) {
    const oldestKey = rateLimitStore.keys().next().value;
    if (oldestKey !== undefined) {
      rateLimitStore.delete(oldestKey);
    }
  }
}

/**
 * Checks whether a client key may proceed under a sliding-window quota.
 */
export function checkRateLimit(clientId: string, options: RateLimitOptions = {}): RateLimitResult {
  const maxRequests = options.maxRequests ?? DEFAULT_MAX_REQUESTS;
  const windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
  const maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
  const now = options.now ?? Date.now();

  const normalizedKey = (clientId || "anonymous").trim().slice(0, 128) || "anonymous";
  const windowStart = now - windowMs;

  const existing = rateLimitStore.get(normalizedKey) ?? [];
  const activeTimestamps = existing.filter((ts) => ts > windowStart);

  if (!rateLimitStore.has(normalizedKey) && rateLimitStore.size >= maxEntries) {
    evictOverflowEntries(windowStart, maxEntries);
  }

  if (activeTimestamps.length >= maxRequests) {
    const oldestActive = activeTimestamps[0] ?? now;
    const resetAt = oldestActive + windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetAt - now) / 1000));
    rateLimitStore.delete(normalizedKey);
    rateLimitStore.set(normalizedKey, activeTimestamps);
    return {
      allowed: false,
      remaining: 0,
      limit: maxRequests,
      retryAfterSeconds,
      resetAt,
    };
  }

  activeTimestamps.push(now);
  rateLimitStore.delete(normalizedKey);
  rateLimitStore.set(normalizedKey, activeTimestamps);

  const oldestActive = activeTimestamps[0] ?? now;
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - activeTimestamps.length),
    limit: maxRequests,
    retryAfterSeconds: 0,
    resetAt: oldestActive + windowMs,
  };
}

/**
 * Clears all tracked client timestamps (intended for test isolation).
 */
export function resetRateLimiter(): void {
  rateLimitStore.clear();
}
