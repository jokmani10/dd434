import fs from "fs";
import path from "path";
import { buildSortedZip, filterSortableFiles, getRangesSync, type UploadedTextFile } from "@/lib/cardSort";

export const runtime = "nodejs";
export const maxDuration = 600;

export async function GET() {
  const fp = path.join(process.cwd(), "data", "tmp-100mb.txt");
  if (!fs.existsSync(fp)) {
    return Response.json({ error: "Test file missing" }, { status: 400 });
  }
  const content = fs.readFileSync(fp, "utf8");
  const files: UploadedTextFile[] = [{ name: "tmp-100mb.txt", content }];

  let ranges;
  try {
    ranges = getRangesSync();
  } catch (e) {
    return Response.json({ error: "Missing ranges.csv" }, { status: 500 });
  }

  const start = Date.now();
  const { buffer, stats, zipName } = await buildSortedZip(ranges, files, "test_sort");
  const elapsed = (Date.now() - start) / 1000;

  const outPath = path.join(process.cwd(), "data", "tmp-100mb-out.zip");
  fs.writeFileSync(outPath, Buffer.from(buffer));

  return Response.json({ elapsed, zipName, zipBytes: buffer.length, stats });
}
