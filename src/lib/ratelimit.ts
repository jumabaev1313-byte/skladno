type Entry = { count: number; resetAt: number };

const g = globalThis as unknown as { rateLimit?: Map<string, Entry> };
const store = g.rateLimit ?? (g.rateLimit = new Map<string, Entry>());

function cleanup(now: number) {
  if (store.size < 500) return;
  for (const [key, entry] of store) if (entry.resetAt <= now) store.delete(key);
}

export function tooManyAttempts(key: string, limit = 8, windowMs = 10 * 60_000) {
  const now = Date.now();
  cleanup(now);
  const entry = store.get(key);
  if (!entry || entry.resetAt <= now) return false;
  return entry.count >= limit;
}

export function registerFailedAttempt(key: string, limit = 8, windowMs = 10 * 60_000) {
  const now = Date.now();
  const entry = store.get(key);
  if (!entry || entry.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return 1;
  }
  entry.count += 1;
  return entry.count;
}

export function clearAttempts(key: string) {
  store.delete(key);
}
