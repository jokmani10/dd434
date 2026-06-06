import { NextResponse } from "next/server";

import { overridesFileExists } from "@/lib/binOverrides";
import { supplementAnyFileExists, supplementFilesStatus } from "@/lib/binSupplement";
import {
  isTelegramBotConfigured,
  isTelegramSendZipConfigured,
} from "@/lib/telegramConfig";

export const runtime = "nodejs";
/** Always read current env (e.g. `.env.local`); avoid caching stale flags. */
export const dynamic = "force-dynamic";

/**
 * Non-secret feature flags for the UI (no tokens exposed).
 */
export async function GET() {
  const telegramBot = isTelegramBotConfigured();
  const telegram = isTelegramSendZipConfigured();
  const extendedBins = supplementAnyFileExists();
  const binSupplements = supplementFilesStatus();
  const binOverrides = overridesFileExists();
  const bincodes = Boolean(process.env.BINCODES_API_KEY?.trim());
  const rapidapi = Boolean(process.env.RAPIDAPI_KEY?.trim());
  const rapidapiGet =
    rapidapi && Boolean(process.env.RAPIDAPI_BIN_GET_HOST?.trim());
  const rapidapiBinIpPost =
    rapidapi && Boolean(process.env.RAPIDAPI_BIN_IP_POST_HOST?.trim());
  const res = NextResponse.json({
    telegram,
    telegramBot,
    extendedBins,
    binOverrides,
    binSupplements,
    bincodes,
    rapidapi,
    rapidapiGet,
    rapidapiBinIpPost,
  });
  res.headers.set(
    "Cache-Control",
    "private, no-cache, no-store, max-age=0, must-revalidate",
  );
  return res;
}
