/**
 * Optional online BIN → country via bincodes.com (requires BINCODES_API_KEY).
 * Only the first 6 digits are sent — never the full PAN.
 * Free tier is limited per day; set BIN_REMOTE_MAX_PER_REQUEST to cap **unique** BINs
 * resolved per upload (see cardSort prefetch). Paid keys can raise the cap.
 * See https://www.bincodes.com/api-bin-checker/ — comply with their terms.
 *
 * Set BINCODES_FORMAT=xml to use format=xml (same endpoint; response parsed
 * for <countrycode>). Never use documentation sample API keys — use your own.
 */

import { parseAlpha2FromBinCheckerJson } from "@/lib/binRapidApiLookup";

type CacheEntry = { cc: string | null; at: number };

const CACHE_TTL_MS = 86_400_000; // 24h
const globalCache = new Map<string, CacheEntry>();

function cacheKey(bin6: string): string {
  return `${bincodesFormat()}:${bin6}`;
}

function cacheGet(bin6: string): string | null | undefined {
  const k = cacheKey(bin6);
  const e = globalCache.get(k);
  if (!e) return undefined;
  if (Date.now() - e.at > CACHE_TTL_MS) {
    globalCache.delete(k);
    return undefined;
  }
  return e.cc;
}

function cacheSet(bin6: string, cc: string | null): void {
  globalCache.set(cacheKey(bin6), { cc, at: Date.now() });
}

function bincodesFormat(): "json" | "xml" {
  const f = (process.env.BINCODES_FORMAT || "json").toLowerCase();
  return f === "xml" ? "xml" : "json";
}

function parseBincodesXml(text: string): string | null {
  if (/<error\b/i.test(text) || /<error>\s*\d+/.test(text)) return null;
  if (/<valid>\s*false\s*<\/valid>/i.test(text)) return null;
  const m = text.match(/<countrycode>\s*([A-Za-z]{2})\s*<\/countrycode>/i);
  if (!m?.[1]) return null;
  const cc = m[1].trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return null;
  return cc;
}

/**
 * Returns ISO alpha-2 or null if not found / error / invalid key.
 */
export async function fetchBincodesCountry(
  bin6: string,
  apiKey: string,
): Promise<string | null> {
  if (!/^\d{6}$/.test(bin6)) return null;
  const cached = cacheGet(bin6);
  if (cached !== undefined) return cached;

  const format = bincodesFormat();
  const url = new URL("https://api.bincodes.com/bin/");
  url.searchParams.set("format", format);
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("bin", bin6);

  let text: string;
  try {
    const res = await fetch(url.toString(), {
      headers: {
        Accept: format === "xml" ? "application/xml,text/xml;q=0.9" : "application/json",
      },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
    text = await res.text();
  } catch {
    cacheSet(bin6, null);
    return null;
  }

  if (format === "xml") {
    const cc = parseBincodesXml(text);
    cacheSet(bin6, cc);
    return cc;
  }

  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    cacheSet(bin6, null);
    return null;
  }

  if (data.error != null) {
    cacheSet(bin6, null);
    return null;
  }
  if (data.valid === false || data.valid === "false") {
    cacheSet(bin6, null);
    return null;
  }
  const direct = String(data.countrycode ?? "")
    .trim()
    .toUpperCase();
  if (/^[A-Z]{2}$/.test(direct)) {
    cacheSet(bin6, direct);
    return direct;
  }
  const parsed = parseAlpha2FromBinCheckerJson(data);
  if (parsed) {
    cacheSet(bin6, parsed);
    return parsed;
  }
  cacheSet(bin6, null);
  return null;
}

export class BincodesRequestBudget {
  private used = 0;

  constructor(
    private readonly apiKey: string | undefined,
    private readonly maxPerRequest: number,
    private readonly delayMs: number,
  ) {}

  get remaining(): number {
    return Math.max(0, this.maxPerRequest - this.used);
  }

  /**
   * Uses API budget only on cache miss (actual HTTP to bincodes).
   */
  async lookupBin6(bin6: string): Promise<string | null> {
    if (!this.apiKey || this.maxPerRequest <= 0) return null;
    const cached = cacheGet(bin6);
    if (cached !== undefined) {
      return cached;
    }
    if (this.used >= this.maxPerRequest) return null;
    const cc = await fetchBincodesCountry(bin6, this.apiKey);
    this.used++;
    if (this.delayMs > 0) {
      await new Promise((r) => setTimeout(r, this.delayMs));
    }
    return cc;
  }
}
