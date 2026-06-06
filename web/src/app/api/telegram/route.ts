import { NextRequest } from "next/server";

import {
  getTelegramBotToken,
  getTelegramChatId,
  getTelegramWebhookSecret,
  isTelegramWebhookEnabled,
} from "@/lib/telegramConfig";
import { telegramGetMe } from "@/lib/telegramSend";

export const runtime = "nodejs";

/**
 * GET — Telegram bot connection info (no secrets). Use `webhookUrl` with
 * BotFather / setWebhook to point updates at POST /api/telegram/webhook.
 */
export async function GET(req: NextRequest) {
  const token = getTelegramBotToken();
  const chatId = getTelegramChatId();
  const secretSet = Boolean(getTelegramWebhookSecret());

  if (!token) {
    return Response.json({
      configured: false,
      sendDocumentConfigured: false,
      webhookEnabled: false,
      botUsername: null as string | null,
      webhookUrl: null as string | null,
      webhookSecretSet: secretSet,
      hint: "Set TELEGRAM_BOT_TOKEN or TELEGRAM_TOKEN; TELEGRAM_CHAT_ID or TELEGRAM_CHAT for zip send.",
    });
  }

  const me = await telegramGetMe(token);
  const origin = req.nextUrl.origin;
  const webhookUrl = `${origin}/api/telegram/webhook`;

  return Response.json({
    configured: true,
    sendDocumentConfigured: Boolean(chatId),
    webhookEnabled: isTelegramWebhookEnabled(),
    botUsername: me.ok ? (me.username ?? null) : null,
    getMeOk: me.ok,
    getMeError: me.ok ? null : me.description,
    webhookUrl,
    webhookSecretSet: secretSet,
    hint: secretSet
      ? "Use setWebhook with secret_token matching TELEGRAM_WEBHOOK_SECRET."
      : "Optional: set TELEGRAM_WEBHOOK_SECRET and pass the same value as secret_token in setWebhook.",
  });
}
