/**
 * Optional BIN → country via RapidAPI.
 * - POST bin-only: RAPIDAPI_BIN_HOST (default bin-check4.p.rapidapi.com), `/?bin=` + body `{ bin }`.
 * - GET: RAPIDAPI_BIN_GET_HOST, `/?bin=`.
 * - POST bin+ip (bin-ip-checker): RAPIDAPI_BIN_IP_POST_HOST, `/?bin=&ip=` + body `{ bin, ip? }`.
 * Set RAPIDAPI_KEY (x-rapidapi-key). Disable default POST with RAPIDAPI_BIN_POST=0.
 * Optional BIN_IP_CHECKER_IP sent with the bin-ip POST provider (fraud / BIN–IP match APIs).
 */

import countries, { type LocaleData } from "i18n-iso-countries";
import en from "i18n-iso-countries/langs/en.json";

countries.registerLocale(en as LocaleData);

type CacheEntry = { cc: string | null; at: number };

const CACHE_TTL_MS = 86_400_000; // 24h
const cache = new Map<string, CacheEntry>();

export type RapidBinCallSpec =
  | { method: "POST"; host: string; body: "bin_only" }
  | { method: "GET"; host: string }
  | { method: "POST"; host: string; body: "bin_ip"; ip?: string };

function cacheKeyFor(spec: RapidBinCallSpec, bin6: string): string {
  if (spec.method === "POST" && spec.body === "bin_ip") {
    return `POST:${spec.host}:binip:${spec.ip ?? ""}:${bin6}`;
  }
  if (spec.method === "POST") {
    return `POST:${spec.host}:bin:${bin6}`;
  }
  return `GET:${spec.host}:${bin6}`;
}

function cacheGet(spec: RapidBinCallSpec, bin6: string): string | null | undefined {
  const k = cacheKeyFor(spec, bin6);
  const e = cache.get(k);
  if (!e) return undefined;
  if (Date.now() - e.at > CACHE_TTL_MS) {
    cache.delete(k);
    return undefined;
  }
  return e.cc;
}

function cacheSet(spec: RapidBinCallSpec, bin6: string, cc: string | null) {
  cache.set(cacheKeyFor(spec, bin6), { cc, at: Date.now() });
}

function rapidPostHost(): string {
  return (
    process.env.RAPIDAPI_BIN_HOST?.trim() || "bin-check4.p.rapidapi.com"
  );
}

function rapidPostEnabled(): boolean {
  const v = (process.env.RAPIDAPI_BIN_POST ?? "1").trim().toLowerCase();
  return v !== "0" && v !== "false" && v !== "off";
}

function rapidGetHost(): string | null {
  const h = process.env.RAPIDAPI_BIN_GET_HOST?.trim();
  return h || null;
}

function rapidBinIpPostHost(): string | null {
  const h = process.env.RAPIDAPI_BIN_IP_POST_HOST?.trim();
  return h || null;
}

function binIpCheckerIp(): string | undefined {
  const ip = process.env.BIN_IP_CHECKER_IP?.trim();
  return ip || undefined;
}

function toAlpha2(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(t)) return t;
  return null;
}

function toAlpha2OrCountryName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (/^[A-Za-z]{2}$/.test(t)) {
    const u = t.toUpperCase();
    return /^[A-Z]{2}$/.test(u) ? u : null;
  }
  if (t.length < 3) return null;
  const cc = countries.getAlpha2Code(t, "en");
  return cc && /^[A-Z]{2}$/.test(cc) ? cc : null;
}

/** Parse common BIN-checker JSON shapes (RapidAPI providers vary). */
export function parseAlpha2FromBinCheckerJson(data: unknown): string | null {
  if (data === null || data === undefined) return null;
  const direct = toAlpha2(data);
  if (direct) return direct;
  if (typeof data !== "object") return null;
  const o = data as Record<string, unknown>;

  for (const k of [
    "countrycode",
    "countryCode",
    "country_code",
    "Country",
    "COUNTRY",
    "alpha2",
    "issuer_country",
    "issuerCountry",
    "IssuerCountry",
    "country_alpha2",
    "isoCountry",
    "countryIso",
    "country_name",
    "countryName",
    "issuingCountry",
    "issuing_country",
    "countryA2",
    "country_a2",
    "binCountry",
    "bin_country",
  ]) {
    const cc = toAlpha2(o[k]) ?? toAlpha2OrCountryName(o[k]);
    if (cc) return cc;
  }

  const fromCountry = parseAlpha2FromBinCheckerJson(o.country);
  if (fromCountry) return fromCountry;

  for (const k of ["issuer", "Issuer"]) {
    const iss = o[k];
    if (iss && typeof iss === "object") {
      const inner = parseAlpha2FromBinCheckerJson(iss);
      if (inner) return inner;
    }
  }

  for (const k of [
    "BIN",
    "bin",
    "result",
    "data",
    "response",
    "payload",
    "binData",
    "bin_info",
    "binInfo",
  ]) {
    const nest = o[k];
    if (nest && typeof nest === "object") {
      const inner = parseAlpha2FromBinCheckerJson(nest);
      if (inner) return inner;
    }
  }

  const countryLike = /country|nation|issuer|alpha|iso/i;
  for (const [k, v] of Object.entries(o)) {
    if (!countryLike.test(k)) continue;
    if (typeof v === "string") {
      const cc = toAlpha2(v) ?? toAlpha2OrCountryName(v);
      if (cc) return cc;
    }
  }

  return null;
}

/**
 * Returns ISO alpha-2 or null if not found / error / invalid key.
 */
export async function fetchRapidApiBinCountry(
  bin6: string,
  apiKey: string,
  spec: RapidBinCallSpec,
): Promise<string | null> {
  if (!/^\d{6}$/.test(bin6)) return null;
  const cached = cacheGet(spec, bin6);
  if (cached !== undefined) return cached;

  let url: string;
  let body: string | undefined;

  if (spec.method === "POST" && spec.body === "bin_ip") {
    const qs = new URLSearchParams({ bin: bin6 });
    if (spec.ip) qs.set("ip", spec.ip);
    url = `https://${spec.host}/?${qs.toString()}`;
    const o: Record<string, string> = { bin: bin6 };
    if (spec.ip) o.ip = spec.ip;
    body = JSON.stringify(o);
  } else if (spec.method === "POST") {
    url = `https://${spec.host}/?bin=${encodeURIComponent(bin6)}`;
    body = JSON.stringify({ bin: bin6 });
  } else {
    url = `https://${spec.host}/?bin=${encodeURIComponent(bin6)}`;
    body = undefined;
  }

  let text: string;
  try {
    const headers: Record<string, string> = {
      "x-rapidapi-key": apiKey,
      "x-rapidapi-host": spec.host,
      "Content-Type": "application/json",
    };
    const res = await fetch(url, {
      method: spec.method,
      headers,
      body,
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
    text = await res.text();
  } catch {
    cacheSet(spec, bin6, null);
    return null;
  }

  let data: unknown;
  try {
    data = JSON.parse(text) as unknown;
  } catch {
    cacheSet(spec, bin6, null);
    return null;
  }

  const cc = parseAlpha2FromBinCheckerJson(data);
  cacheSet(spec, bin6, cc);
  return cc;
}

export class RapidApiRequestBudget {
  private used = 0;

  constructor(
    private readonly apiKey: string | undefined,
    private readonly maxPerRequest: number,
    private readonly delayMs: number,
    private readonly spec: RapidBinCallSpec,
  ) {}

  get remaining(): number {
    return Math.max(0, this.maxPerRequest - this.used);
  }

  /** Uses API budget only on cache miss (actual HTTP). */
  async lookupBin6(bin6: string): Promise<string | null> {
    if (!this.apiKey || this.maxPerRequest <= 0) return null;
    const cached = cacheGet(this.spec, bin6);
    if (cached !== undefined) {
      return cached;
    }
    if (this.used >= this.maxPerRequest) return null;
    const cc = await fetchRapidApiBinCountry(bin6, this.apiKey, this.spec);
    this.used++;
    if (this.delayMs > 0) {
      await new Promise((r) => setTimeout(r, this.delayMs));
    }
    return cc;
  }
}

/** POST bin-only (bin-check4-style); null if disabled. */
export function rapidPostSpec(): RapidBinCallSpec | null {
  if (!rapidPostEnabled()) return null;
  const host = rapidPostHost();
  return host ? { method: "POST", host, body: "bin_only" } : null;
}

/** GET host; null if unset. */
export function rapidGetSpec(): RapidBinCallSpec | null {
  const host = rapidGetHost();
  return host ? { method: "GET", host } : null;
}

/** POST bin (+ optional IP) for bin-ip-checker-style APIs. */
export function rapidBinIpPostSpec(): RapidBinCallSpec | null {
  const host = rapidBinIpPostHost();
  if (!host) return null;
  const ip = binIpCheckerIp();
  return { method: "POST", host, body: "bin_ip", ip };
}
