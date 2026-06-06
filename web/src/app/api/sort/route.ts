import { NextRequest } from "next/server";

import {
  buildSortedZip,
  filterSortableFiles,
  getRangesSync,
  type UploadedTextFile,
} from "@/lib/cardSort";
import {
  getTelegramBotToken,
  getTelegramChatId,
  shouldAutoSendZipToTelegram,
} from "@/lib/telegramConfig";
import { sendTelegramDocument } from "@/lib/telegramSend";

export const runtime = "nodejs";
/** Allow large uploads and longer processing for big batches. */
export const maxDuration = 300;

// Default total upload cap (can be overridden with UPLOAD_MAX_BYTES env var)
const DEFAULT_MAX_TOTAL_BYTES = 100 * 1024 * 1024;
const MAX_TOTAL_BYTES = Number(
  process.env.UPLOAD_MAX_BYTES ?? DEFAULT_MAX_TOTAL_BYTES,
);

export async function POST(req: NextRequest) {
  const contentType = req.headers.get("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    return Response.json({ error: "Invalid form data" }, { status: 400 });
  }

  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i);
  const boundary = boundaryMatch?.[1] || boundaryMatch?.[2];
  if (!boundary) {
    return Response.json({ error: "Invalid form data boundary" }, { status: 400 });
  }

  let rawBody: string;
  try {
    rawBody = await req.text();
  } catch {
    return Response.json({ error: "Invalid form data" }, { status: 400 });
  }

  const uploaded: UploadedTextFile[] = [];
  let total = 0;
  const parts = rawBody
    .split(`--${boundary}`)
    .map((part) => part.replace(/^\r\n|\r\n$/g, ""))
    .filter(Boolean)
    .filter((part) => !part.startsWith("--"));

  for (const part of parts) {
    const headerEnd = part.indexOf("\r\n\r\n");
    if (headerEnd === -1) continue;

    const headers = part.slice(0, headerEnd);
    const body = part.slice(headerEnd + 4).replace(/\r\n$/, "");

    if (!/name="files"/i.test(headers)) continue;
    const filenameMatch = headers.match(/filename="([^"]*)"/i);
    const name = filenameMatch?.[1] || "upload.txt";
    const bytes = Buffer.byteLength(body, "utf8");
    if (bytes === 0) continue;

    total += bytes;
    if (total > MAX_TOTAL_BYTES) {
      return Response.json(
        {
          error: `Total upload size exceeds ${MAX_TOTAL_BYTES / (1024 * 1024)} MB limit.`,
        },
        { status: 413 },
      );
    }

    uploaded.push({ name, content: body });
  }

  const sortable = filterSortableFiles(uploaded);
  if (sortable.length === 0) {
    return Response.json(
      {
        error:
          "No supported files (.txt, .csv, .lst, .log) with content were uploaded.",
      },
      { status: 400 },
    );
  }

  let ranges;
  try {
    ranges = getRangesSync();
  } catch {
    return Response.json(
      { error: "BIN database missing on server (data/ranges.csv)." },
      { status: 500 },
    );
  }

  const stamp = new Date()
    .toISOString()
    .replace(/[-:]/g, "")
    .replace("T", "_")
    .slice(0, 15);
  const bundleName = `cards_sorted_${stamp}`;

  const { buffer, stats, zipName } = await buildSortedZip(
    ranges,
    sortable,
    bundleName,
  );

  const wantTelegram = shouldAutoSendZipToTelegram();
  const token = getTelegramBotToken();
  const chatId = getTelegramChatId();
  const TELEGRAM_MAX_BYTES = 20 * 1024 * 1024;

  let telegramSent: "yes" | "no" | "skipped" = "no";
  let telegramError = "";
  if (wantTelegram && token && chatId && buffer.length <= TELEGRAM_MAX_BYTES) {
    const tg = await sendTelegramDocument({
      botToken: token,
      chatId,
      filename: zipName,
      buffer,
    });
    if (tg.ok) telegramSent = "yes";
    else {
      telegramSent = "no";
      telegramError = tg.description.slice(0, 500);
    }
  } else if (wantTelegram && buffer.length > TELEGRAM_MAX_BYTES) {
    telegramSent = "skipped";
  }

  const headers = new Headers();
  headers.set("Content-Type", "application/zip");
  headers.set("Content-Disposition", `attachment; filename="${zipName}"`);
  headers.set("X-Sort-Stats", encodeURIComponent(JSON.stringify(stats)));
  headers.set("X-Telegram-Sent", telegramSent);
  if (telegramError) {
    headers.set("X-Telegram-Error", encodeURIComponent(telegramError));
  }

  return new Response(Buffer.from(buffer), { status: 200, headers });
}
