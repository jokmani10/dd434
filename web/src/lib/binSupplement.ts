import { parse } from "csv-parse";
import fs, { createReadStream, createWriteStream } from "fs";
import https from "https";
import path from "path";

/** First file (large), then second — second only fills BINs still missing from the first. */
export const BIN_SUPPLEMENT_FILES = [
  "bin-list-data.csv",
  "bin-list-extra.csv",
] as const;

const BIN_SUPPLEMENT_URLS = [
  "https://raw.githubusercontent.com/venelinkochev/bin-list-data/master/bin-list-data.csv",
  "https://raw.githubusercontent.com/iannuttall/binlist-data/master/binlist-data.csv",
] as const;

/** `false` = not loaded yet; `null` = no files / empty; otherwise map 6-digit BIN → ISO alpha-2 */
let supplementMemo: Map<string, string> | null | false = false;

export function normalizeBin6Key(raw: string): string {
  const d = raw.replace(/\D/g, "");
  if (d.length >= 6) return d.slice(0, 6);
  if (d.length === 0) return "";
  return d.padStart(6, "0");
}

function countryCodeFromRow(r: Record<string, string>): string | null {
  const iso = String(r.isoCode2 ?? r.alpha_2 ?? r.Alpha_2 ?? "")
    .trim()
    .toUpperCase();
  if (/^[A-Z]{2}$/.test(iso)) return iso;
  return null;
}

function binKeyFromRow(r: Record<string, string>): string {
  return normalizeBin6Key(
    String(r.BIN ?? r.bin ?? r.Bin ?? "").trim(),
  );
}

export function supplementAnyFileExists(): boolean {
  const root = path.join(process.cwd(), "data");
  return BIN_SUPPLEMENT_FILES.some((name) => fs.existsSync(path.join(root, name)));
}

export function supplementFilesStatus(): { name: string; present: boolean }[] {
  const root = path.join(process.cwd(), "data");
  return BIN_SUPPLEMENT_FILES.map((name) => ({
    name,
    present: fs.existsSync(path.join(root, name)),
  }));
}

function downloadFile(url: string, destPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        resolve(downloadFile(res.headers.location, destPath));
        res.resume();
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode} for ${url}`));
        return;
      }

      const out = createWriteStream(destPath);
      res.pipe(out);
      out.on("finish", () => {
        out.close(() => resolve());
      });
      out.on("error", reject);
    });

    req.on("error", reject);
  });
}

const AUTO_DOWNLOAD_SUPPLEMENT =
  process.env.BIN_SUPPLEMENT_DOWNLOAD === "true";

async function ensureSupplementFiles(): Promise<void> {
  const dataDir = path.join(process.cwd(), "data");
  await fs.promises.mkdir(dataDir, { recursive: true });

  for (const [idx, fileName] of BIN_SUPPLEMENT_FILES.entries()) {
    const filePath = path.join(dataDir, fileName);
    if (fs.existsSync(filePath)) continue;
    await downloadFile(BIN_SUPPLEMENT_URLS[idx], filePath);
  }
}

async function mergeOneCsvIntoMap(
  filePath: string,
  map: Map<string, string>,
): Promise<void> {
  const stream = createReadStream(filePath, { encoding: "utf8" });
  const parser = stream.pipe(
    parse({
      columns: true,
      skip_empty_lines: true,
      relax_column_count: true,
      relax_quotes: true,
      skip_records_with_error: true,
      bom: true,
    }),
  );
  for await (const row of parser) {
    const r = row as Record<string, string>;
    const bin = binKeyFromRow(r);
    const cc = countryCodeFromRow(r);
    if (bin.length === 6 && cc && !map.has(bin)) {
      map.set(bin, cc);
    }
  }
}

/**
 * Merges optional BIN CSVs in order (venelinkochev format: BIN, isoCode2;
 * iannuttall format: bin, alpha_2). Second file only adds BINs not already set.
 * Run `npm run download:bins` and/or `npm run download:bins:extra`.
 */
export async function getBinSupplementMap(): Promise<Map<string, string> | null> {
  if (supplementMemo !== false) {
    return supplementMemo;
  }

  if (AUTO_DOWNLOAD_SUPPLEMENT) {
    try {
      await ensureSupplementFiles();
    } catch {
      // Fall back to the local database if the supplement downloads are unavailable.
    }
  }

  const dataDir = path.join(process.cwd(), "data");
  const paths = BIN_SUPPLEMENT_FILES.map((n) => path.join(dataDir, n)).filter(
    (p) => fs.existsSync(p),
  );
  if (paths.length === 0) {
    supplementMemo = null;
    return null;
  }
  const map = new Map<string, string>();
  for (const fp of paths) {
    await mergeOneCsvIntoMap(fp, map);
  }
  supplementMemo = map.size > 0 ? map : null;
  return supplementMemo;
}
