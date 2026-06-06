import { parse } from "csv-parse/sync";
import fs from "fs";
import path from "path";

import { normalizeBin6Key } from "@/lib/binSupplement";

const MAIN_FILE = "bin_overrides.csv";
const EXTRA_FILE = "bin_overrides_extra.csv";

let overridesCache: Map<string, string> | false = false;
let overridesMtimeMs = 0;

function parseOverridesCsv(text: string): Record<string, string>[] {
  return parse(text, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
    bom: true,
  }) as Record<string, string>[];
}

function applyRows(
  map: Map<string, string>,
  records: Record<string, string>[],
  onlyIfMissing: boolean,
) {
  for (const row of records) {
    const raw =
      String(row.bin ?? row.BIN ?? row.iin ?? "").trim() ||
      String(row.Bin ?? "").trim();
    const bin = normalizeBin6Key(raw);
    const cc = String(row.country ?? row.isoCode2 ?? row.cc ?? "")
      .trim()
      .toUpperCase();
    if (bin.length !== 6 || !/^[A-Z]{2}$/.test(cc)) continue;
    if (onlyIfMissing && map.has(bin)) continue;
    map.set(bin, cc);
  }
}

function maxMtime(paths: string[]): number {
  let m = 0;
  for (const p of paths) {
    if (fs.existsSync(p)) m = Math.max(m, fs.statSync(p).mtimeMs);
  }
  return m;
}

/**
 * `data/bin_overrides.csv` then optional `data/bin_overrides_extra.csv`.
 * Extra rows only fill BINs not already set in the main file (main wins on duplicate).
 * Highest priority in the sort pipeline. Reloads when either file changes (max mtime).
 */
export function getBinOverridesSync(): Map<string, string> {
  const root = path.join(process.cwd(), "data");
  const fpMain = path.join(root, MAIN_FILE);
  const fpExtra = path.join(root, EXTRA_FILE);
  const mtime = maxMtime([fpMain, fpExtra]);

  if (!fs.existsSync(fpMain) && !fs.existsSync(fpExtra)) {
    overridesCache = new Map();
    overridesMtimeMs = 0;
    return overridesCache;
  }

  if (overridesCache !== false && mtime <= overridesMtimeMs) {
    return overridesCache;
  }

  overridesMtimeMs = mtime;
  const map = new Map<string, string>();
  if (fs.existsSync(fpMain)) {
    applyRows(map, parseOverridesCsv(fs.readFileSync(fpMain, "utf8")), false);
  }
  if (fs.existsSync(fpExtra)) {
    applyRows(map, parseOverridesCsv(fs.readFileSync(fpExtra, "utf8")), true);
  }
  overridesCache = map;
  return overridesCache;
}

export function overridesFileExists(): boolean {
  const root = path.join(process.cwd(), "data");
  return (
    fs.existsSync(path.join(root, MAIN_FILE)) ||
    fs.existsSync(path.join(root, EXTRA_FILE))
  );
}
