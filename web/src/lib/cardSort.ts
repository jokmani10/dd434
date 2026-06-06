import { parse } from "csv-parse/sync";
import countries, { type LocaleData } from "i18n-iso-countries";
import en from "i18n-iso-countries/langs/en.json";
import fs from "fs";
import JSZip from "jszip";
import path from "path";

import {
  RapidApiRequestBudget,
  rapidBinIpPostSpec,
  rapidGetSpec,
  rapidPostSpec,
} from "@/lib/binRapidApiLookup";
import { BincodesRequestBudget } from "@/lib/binRemoteLookup";
import { getBinOverridesSync } from "@/lib/binOverrides";
import { getBinSupplementMap } from "@/lib/binSupplement";

countries.registerLocale(en as LocaleData);

export type BinRange = {
  low: number;
  high: number;
  country: string;
  bank: string;
};

const ALLOWED_EXT = new Set([".txt", ".csv", ".lst", ".log"]);
const PAN_RE = /\d{13,19}/;

let rangesCache: BinRange[] | null = null;
let prefixCountryCache: Map<string, string> | null = null;
// Map length -> sorted ranges for that length (used for binary search lookups)
let rangesIndexByLen: Map<number, BinRange[]> | null = null;

function buildPrefixCountryMap(ranges: BinRange[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const range of ranges) {
    const prefixLen = Math.max(numDigits(range.low), numDigits(range.high));
    const scale = Math.max(0, prefixLen - 6);
    const start = Math.floor(range.low / 10 ** scale);
    const end = Math.floor(range.high / 10 ** scale);
    for (let value = start; value <= end; value += 1) {
      const key = String(value).padStart(6, "0");
      map.set(key, range.country);
    }
  }
  return map;
}

function buildRangesIndexByLen(ranges: BinRange[]): Map<number, BinRange[]> {
  const m = new Map<number, BinRange[]>();
  for (const r of ranges) {
    const len = Math.max(numDigits(r.low), numDigits(r.high));
    const arr = m.get(len) ?? [];
    arr.push(r);
    m.set(len, arr);
  }
  // sort each array by low
  for (const [k, arr] of m.entries()) {
    arr.sort((a, b) => a.low - b.low);
    m.set(k, arr);
  }
  return m;
}

export function parseRangesCsv(csvText: string): BinRange[] {
  const records = parse(csvText, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
  }) as Record<string, string>[];

  const rows: BinRange[] = [];
  for (const row of records) {
    const startS = (row.iin_start ?? "").trim();
    if (!startS) continue;
    const low = parseInt(startS, 10);
    const endS = (row.iin_end ?? "").trim();
    const high = endS ? parseInt(endS, 10) : low;
    const country = (row.country ?? "").trim().toUpperCase() || "XX";
    const bank = (row.bank_name ?? "").trim();
    rows.push({ low, high, country, bank });
  }
  rows.sort((a, b) => a.low - b.low);
  prefixCountryCache = buildPrefixCountryMap(rows);
  return rows;
}

export function getRangesSync(): BinRange[] {
  if (rangesCache) return rangesCache;
  const fp = path.join(process.cwd(), "data", "ranges.csv");
  const csvText = fs.readFileSync(fp, "utf8");
  rangesCache = parseRangesCsv(csvText);
  prefixCountryCache = prefixCountryCache ?? buildPrefixCountryMap(rangesCache);
  rangesIndexByLen = rangesIndexByLen ?? buildRangesIndexByLen(rangesCache);
  return rangesCache;
}

function numDigits(n: number): number {
  if (n <= 0) return 1;
  return Math.floor(Math.log10(n)) + 1;
}

/**
 * Match PAN digits against ranges.csv. Rows use 6-, 7-, or 8-digit IINs; we
 * compare using that length. If several ranges match, the longest IIN wins.
 */
export function lookupBin(ranges: BinRange[], panDigits: string): string {
  const d = panDigits;
  if (d.length < 6) return "XX";

  const prefix6 = d.slice(0, 6);
  const cached = prefixCountryCache?.get(prefix6);
  if (cached) return cached;
  // Try longest IIN lengths first (e.g., 8 -> 7 -> 6). Use prebuilt per-length
  // sorted ranges and binary search to avoid scanning the whole ranges list.
  let bestCountry = "XX";
  if (rangesIndexByLen) {
    const lens = Array.from(rangesIndexByLen.keys()).sort((a, b) => b - a);
    for (const len of lens) {
      if (d.length < len) continue;
      const pref = parseInt(d.slice(0, len), 10);
      const arr = rangesIndexByLen.get(len)!;
      // binary search by low to find candidate range
      let lo = 0;
      let hi = arr.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const r = arr[mid];
        if (pref < r.low) {
          hi = mid - 1;
        } else if (pref > r.high) {
          lo = mid + 1;
        } else {
          // match
          return r.country;
        }
      }
    }
  }
  return bestCountry;
}

/**
 * 1) bin_overrides.csv  2) ranges.csv  3) merged BIN CSVs  4) remote prefetch (Bincodes / RapidAPI)
 */
export function lookupCountry(
  ranges: BinRange[],
  panDigits: string,
  supplement: Map<string, string> | null,
  overrides: Map<string, string>,
  remotePrefetch?: Map<string, string> | null,
): string {
  if (panDigits.length < 6) return "XX";
  const bin6 = panDigits.slice(0, 6);
  const o = overrides.get(bin6);
  if (o) return o;

  const fromRanges = lookupBin(ranges, panDigits);
  if (fromRanges !== "XX") return fromRanges;

  if (supplement?.get(bin6)) return supplement.get(bin6)!;
  const pre = remotePrefetch?.get(bin6);
  if (pre) return pre;
  return "XX";
}

/**
 * Unique 6-digit BINs still XX after local DBs, **highest line-count first** so
 * remote API budget resolves the biggest No_BIN_match buckets first.
 */
export function collectUnknownBin6s(
  ranges: BinRange[],
  supplement: Map<string, string> | null,
  overrides: Map<string, string>,
  files: UploadedTextFile[],
): string[] {
  const counts = new Map<string, number>();
  for (const f of files) {
    for (const line of f.content.split(/\r?\n/)) {
      const raw = line.replace(/\r$/, "");
      if (!raw.trim()) continue;
      const pan = extractFirstPan(raw);
      if (!pan || pan.length < 6) continue;
      if (lookupCountry(ranges, pan, supplement, overrides, null) === "XX") {
        const bin6 = pan.slice(0, 6);
        counts.set(bin6, (counts.get(bin6) ?? 0) + 1);
      }
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([bin6]) => bin6);
}

/** All lines whose BIN never resolves to a country (XX) go under this folder. */
export const NO_BIN_MATCH_FOLDER = "No_BIN_match";

/** English country name for any ISO 3166-1 alpha-2 code from BIN data; safe for folder names. */
export function countryFolderName(alpha2: string): string {
  const label = countries.getName(alpha2, "en", { select: "official" });
  if (label) {
    return sanitizeFilename(
      label.replace(/\s+/g, "_").replace(/[,()'"]/g, ""),
    );
  }
  return sanitizeFilename(alpha2 || "Unknown_code");
}

export function extractFirstPan(line: string): string | null {
  const m = line.match(PAN_RE);
  return m ? m[0] : null;
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[<>:"/\\|?*]/g, "_");
}

/** Prefix in flat zip names: `{prefix}_{originalFileName}` (no per-country subfolders). */
export function countryFilePrefix(groupKey: string): string {
  if (groupKey === "_NoCardNumber") return "No_card_number_on_line";
  return sanitizeFilename(groupKey);
}

export type UploadedTextFile = { name: string; content: string };

function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i).toLowerCase() : "";
}

export function filterSortableFiles(
  files: UploadedTextFile[],
): UploadedTextFile[] {
  return files.filter((f) => ALLOWED_EXT.has(extOf(f.name)));
}

export type SortStats = Record<string, number>;

export async function buildSortedZip(
  ranges: BinRange[],
  files: UploadedTextFile[],
  bundleName: string,
): Promise<{ buffer: Buffer; stats: SortStats; zipName: string }> {
  const startAll = Date.now();
  console.log(`[sort] buildSortedZip start - files=${files.length}`);
  const supplement = await getBinSupplementMap();
  console.log(`[sort] supplement entries=${supplement?.size ?? 0}`);
  const overrides = getBinOverridesSync();
  const bincodesKey = process.env.BINCODES_API_KEY?.trim();
  const rapidKey = process.env.RAPIDAPI_KEY?.trim();
  const defaultRemoteCap = process.env.VERCEL ? "120" : "400";
  const maxRemote = Math.max(
    0,
    parseInt(
      process.env.BIN_REMOTE_MAX_PER_REQUEST || defaultRemoteCap,
      10,
    ),
  );
  const remoteDelay = Math.max(
    0,
    parseInt(process.env.BIN_REMOTE_DELAY_MS || "120", 10),
  );

  const unknownBins = collectUnknownBin6s(
    ranges,
    supplement,
    overrides,
    files,
  );
  console.log(`[sort] unknownBins=${unknownBins.length}`);
  const remotePrefetch = new Map<string, string>();
  const bincodesBudget =
    bincodesKey && maxRemote > 0
      ? new BincodesRequestBudget(bincodesKey, maxRemote, remoteDelay)
      : null;
  const postSpec = rapidKey && maxRemote > 0 ? rapidPostSpec() : null;
  const getSpec = rapidKey && maxRemote > 0 ? rapidGetSpec() : null;
  const binIpPostSpec = rapidKey && maxRemote > 0 ? rapidBinIpPostSpec() : null;
  const rapidPostBudget =
    rapidKey && maxRemote > 0 && postSpec
      ? new RapidApiRequestBudget(rapidKey, maxRemote, remoteDelay, postSpec)
      : null;
  const rapidGetBudget =
    rapidKey && maxRemote > 0 && getSpec
      ? new RapidApiRequestBudget(rapidKey, maxRemote, remoteDelay, getSpec)
      : null;
  const rapidBinIpBudget =
    rapidKey && maxRemote > 0 && binIpPostSpec
      ? new RapidApiRequestBudget(rapidKey, maxRemote, remoteDelay, binIpPostSpec)
      : null;

  if (
    unknownBins.length > 0 &&
    (bincodesBudget ||
      rapidPostBudget ||
      rapidGetBudget ||
      rapidBinIpBudget)
  ) {
    console.log(`[sort] starting remote prefetch (unknownBins=${unknownBins.length})`);
    // Resolve unknown BIN6 codes in parallel batches to reduce wall-clock time.
    const concurrency = Math.max(
      1,
      parseInt(process.env.BIN_REMOTE_CONCURRENCY || "10", 10),
    );
    for (let i = 0; i < unknownBins.length; i += concurrency) {
      const batch = unknownBins.slice(i, i + concurrency);
      await Promise.all(
        batch.map(async (bin6) => {
          let cc: string | null = null;
          if (bincodesBudget) cc = await bincodesBudget.lookupBin6(bin6);
          if (!cc && rapidPostBudget) cc = await rapidPostBudget.lookupBin6(bin6);
          if (!cc && rapidGetBudget) cc = await rapidGetBudget.lookupBin6(bin6);
          if (!cc && rapidBinIpBudget) cc = await rapidBinIpBudget.lookupBin6(bin6);
          if (cc) remotePrefetch.set(bin6, cc);
        }),
      );
    }
    console.log(`[sort] remote prefetch done - got=${remotePrefetch.size}`);
  }

  const zip = new JSZip();
  const stats: SortStats = {};

  const destNames = uniqueDestFiles(files.map((f) => f.name));

  for (let i = 0; i < files.length; i++) {
    const { name, content } = files[i];
    const destName = destNames[i];
    const buffers = new Map<string, string[]>();

    const lines = content.split(/\r?\n/);
    for (const line of lines) {
      const raw = line.replace(/\r$/, "");
      if (!raw.trim()) continue;

      let folder: string;
      const pan = extractFirstPan(raw);
      if (!pan) {
        folder = "_NoCardNumber";
      } else {
        if (pan.length < 6) folder = "_NoCardNumber";
        else {
          const alpha2 = lookupCountry(
            ranges,
            pan,
            supplement,
            overrides,
            remotePrefetch,
          );
          folder =
            alpha2 === "XX" ? NO_BIN_MATCH_FOLDER : countryFolderName(alpha2);
        }
      }
      const arr = buffers.get(folder);
      if (arr) arr.push(raw + "\n");
      else buffers.set(folder, [raw + "\n"]);
      stats[folder] = (stats[folder] ?? 0) + 1;
    }

    for (const [folder, lineChunks] of buffers) {
      const prefix = countryFilePrefix(folder);
      const outName = sanitizeFilename(`${prefix}_${destName}`);
      zip.file(outName, lineChunks.join(""));
    }
  }

  console.log(`[sort] generating zip ...`);
  const genStart = Date.now();
  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
  });
  const genMs = Date.now() - genStart;
  const zipName = `${bundleName}.zip`;
  console.log(`[sort] zip generated ${buffer.length} bytes genMs=${genMs} totalMs=${Date.now()-startAll}`);
  return { buffer, stats, zipName };
}

function uniqueDestFiles(names: string[]): string[] {
  const used = new Map<string, number>();
  return names.map((raw) => {
    const base = sanitizeFilename(raw.split(/[/\\]/).pop() || "file.txt") || "file.txt";
    const c = used.get(base.toLowerCase()) ?? 0;
    used.set(base.toLowerCase(), c + 1);
    if (c === 0) return base;
    const dot = base.lastIndexOf(".");
    if (dot > 0) {
      return `${base.slice(0, dot)}_${c}${base.slice(dot)}`;
    }
    return `${base}_${c}`;
  });
}
