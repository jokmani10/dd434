import { NextRequest } from "next/server";

import {
  getTelegramBotToken,
  getTelegramWebhookSecret,
  isTelegramWebhookEnabled,
} from "@/lib/telegramConfig";
import { telegramSendMessage } from "@/lib/telegramSend";

export const runtime = "nodejs";
export const maxDuration = 30;

type TelegramUpdate = {
  message?: {
    chat?: { id: number };
    text?: string;
  };
};

/**
 * Telegram Bot API webhook. Register URL with:
 * https://api.telegram.org/bot<token>/setWebhook?url=<webhookUrl>
 * (and secret_token if TELEGRAM_WEBHOOK_SECRET is set).
 */
export async function POST(req: NextRequest) {
  if (!isTelegramWebhookEnabled()) {
    return Response.json({ ok: false, error: "webhook_disabled" }, { status: 503 });
  }

  const secret = getTelegramWebhookSecret();
  if (secret) {
    const got = req.headers.get("x-telegram-bot-api-secret-token");
    if (got !== secret) {
      return new Response("Forbidden", { status: 403 });
    }
  }

  const token = getTelegramBotToken();
  if (!token) {
    return Response.json({ ok: false, error: "not_configured" }, { status: 503 });
  }

  let update: TelegramUpdate;
  try {
    update = (await req.json()) as TelegramUpdate;
  } catch {
    return new Response("invalid json", { status: 400 });
  }

  const msg = update.message;
  if (msg?.chat?.id != null && typeof msg.text === "string") {
    const t = msg.text.trim();
    if (t === "/start" || t.startsWith("/start ")) {
      const lines = [
        "BIN country sorter bot.",
        "Use the web app to upload files; optional send to Telegram uses sendDocument to TELEGRAM_CHAT_ID (or TELEGRAM_CHAT).",
        "",
        `Your chat id for env: ${msg.chat.id}`,
      ];
      await telegramSendMessage({
        botToken: token,
        chatId: msg.chat.id,
        text: lines.join("\n"),
      });
    }
  }

  return Response.json({ ok: true });
}
