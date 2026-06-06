/**
 * Telegram Bot — all settings from environment (server-only).
 *
 * Primary names:
 * - TELEGRAM_BOT_TOKEN — Bot API token from @BotFather
 * - TELEGRAM_CHAT_ID — Destination chat for sendDocument (zip from /api/sort)
 * - TELEGRAM_WEBHOOK_SECRET — Optional; must match setWebhook secret_token header
 * - TELEGRAM_WEBHOOK_ENABLED — `1` (default) / `0` to disable POST /api/telegram/webhook
 * - TELEGRAM_AUTO_SEND_ZIP — `1` (default): after each sort, send the zip via sendDocument when token + chat are set. Set `0` to only download in the browser.
 *
 * Aliases (same meaning):
 * - TELEGRAM_TOKEN → token
 * - TELEGRAM_CHAT → chat id
 */

function trimEnv(key: string): string | undefined {
  const v = process.env[key]?.trim();
  return v || undefined;
}

/** Bot API token. */
export function getTelegramBotToken(): string | undefined {
  return trimEnv("TELEGRAM_BOT_TOKEN") ?? trimEnv("TELEGRAM_TOKEN");
}

/** Chat id for sendDocument (numeric string or @channelusername). */
export function getTelegramChatId(): string | undefined {
  return trimEnv("TELEGRAM_CHAT_ID") ?? trimEnv("TELEGRAM_CHAT");
}

export function getTelegramWebhookSecret(): string | undefined {
  return trimEnv("TELEGRAM_WEBHOOK_SECRET");
}

export function isTelegramWebhookEnabled(): boolean {
  if (!getTelegramBotToken()) return false;
  const v = (process.env.TELEGRAM_WEBHOOK_ENABLED ?? "1").trim().toLowerCase();
  return v !== "0" && v !== "false" && v !== "off";
}

export function isTelegramBotConfigured(): boolean {
  return Boolean(getTelegramBotToken());
}

/** Bot token + chat id present (can sendDocument). */
export function isTelegramSendZipConfigured(): boolean {
  return Boolean(getTelegramBotToken() && getTelegramChatId());
}

/** After /api/sort, auto-send zip to Telegram when configured (default on). */
export function shouldAutoSendZipToTelegram(): boolean {
  if (!isTelegramSendZipConfigured()) return false;
  const v = (process.env.TELEGRAM_AUTO_SEND_ZIP ?? "1").trim().toLowerCase();
  return v !== "0" && v !== "false" && v !== "off";
}
