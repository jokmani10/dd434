/**
 * Downloads venelinkochev/bin-list-data (CC BY 4.0) into data/bin-list-data.csv
 * (~27 MB). Improves country matching for BINs missing from binlist/data ranges.csv
 */

import { createWriteStream } from "fs";
import { mkdir } from "fs/promises";
import https from "https";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const destDir = join(__dirname, "..", "data");
const destFile = join(destDir, "bin-list-data.csv");
const url =
  "https://raw.githubusercontent.com/venelinkochev/bin-list-data/master/bin-list-data.csv";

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
