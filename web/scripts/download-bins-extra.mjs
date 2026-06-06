/**
 * Second BIN list (iannuttall/binlist-data, ~2.7 MB) → data/bin-list-extra.csv
 * Merged after bin-list-data.csv; fills BINs still missing there.
 */

import { createWriteStream } from "fs";
import { mkdir } from "fs/promises";
import https from "https";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const destDir = join(__dirname, "..", "data");
const destFile = join(destDir, "bin-list-extra.csv");
const url =
  "https://raw.githubusercontent.com/iannuttall/binlist-data/master/binlist-data.csv";

await mkdir(destDir, { recursive: true });

await new Promise((resolve, reject) => {
  const out = createWriteStream(destFile);
  const req = https.get(url, (res) => {
    if (res.statusCode !== 200) {
      reject(new Error(`HTTP ${res.statusCode}`));
      return;
    }
    res.pipe(out);
    out.on("finish", () => resolve(null));
    out.on("error", reject);
  });
  req.on("error", reject);
});

console.log("Wrote", destFile);
