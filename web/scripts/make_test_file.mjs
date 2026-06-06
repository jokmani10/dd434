import fs from "fs";
const OUT = new URL("../tmp-100mb.txt", import.meta.url);
const TARGET = 100 * 1024 * 1024;
const stream = fs.createWriteStream(OUT, { flags: "w" });
let written = 0;
const line = "4111111111111111,example@example.com,Some text here\n";
(async () => {
  while (written < TARGET) {
    const ok = stream.write(line);
    written += Buffer.byteLength(line, "utf8");
    if (!ok) await new Promise((r) => stream.once("drain", r));
  }
  stream.end(() => {
    console.log(`Wrote ${written} bytes to ${OUT.pathname}`);
  });
})();
