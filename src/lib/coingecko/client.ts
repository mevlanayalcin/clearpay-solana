const DEFAULT_BASE = "https://pro-api.coingecko.com/api/v3";

interface CacheEntry<T> {
  expiresAt: number;
  data: T;
  fetchedAt: string;
}

const cache = new Map<string, CacheEntry<unknown>>();

export function getCoinGeckoConfig() {
  const apiKey = process.env.COINGECKO_API_KEY?.trim();
  const baseUrl = (process.env.COINGECKO_API_BASE?.trim() || DEFAULT_BASE).replace(/\/$/, "");
  if (!apiKey) {
    throw new Error("Missing server-side COINGECKO_API_KEY environment variable.");
  }
  return { apiKey, baseUrl };
}

export async function cgFetch<T>(
  path: string,
  options: { ttlMs?: number } = {}
): Promise<{ data: T; fetchedAt: string; cached: boolean }> {
  const ttlMs = options.ttlMs ?? 30_000;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  const now = Date.now();
  const hit = cache.get(normalized);
  if (hit && hit.expiresAt > now) {
    return { data: hit.data as T, fetchedAt: hit.fetchedAt, cached: true };
  }

  const { apiKey, baseUrl } = getCoinGeckoConfig();
  const res = await fetch(`${baseUrl}${normalized}`, {
    headers: {
      "x-cg-pro-api-key": apiKey,
      accept: "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`CoinGecko ${res.status} on ${normalized.split("?")[0]}: ${text.slice(0, 140)}`);
  }

  const data = (await res.json()) as T;
  const fetchedAt = new Date().toISOString();
  cache.set(normalized, { expiresAt: now + ttlMs, data, fetchedAt });
  if (cache.size > 300) {
    const first = cache.keys().next().value;
    if (first) cache.delete(first);
  }
  return { data, fetchedAt, cached: false };
}
