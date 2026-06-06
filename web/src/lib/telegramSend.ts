/**
 * Send a file to a Telegram chat using Bot API sendDocument.
 * Token and chat id must come from server env only — never from the client.
 */

export type TelegramSendResult =
  | { ok: true }
  | { ok: false; description: string };

export async function sendTelegramDocument(params: {
  botToken: string;
  chatId: string;
  filename: string;
  buffer: Buffer;
}): Promise<TelegramSendResult> {
  const { botToken, chatId, filename, buffer } = params;
  const url = `https://api.telegram.org/bot${botToken}/sendDocument`;

  const form = new FormData();
  form.set("chat_id", chatId);
  form.set(
    "document",
    new File([new Uint8Array(buffer)], filename, { type: "application/zip" }),
  );

  const res = await fetch(url, { method: "POST", body: form, signal: AbortSignal.timeout(600_000) });
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, description: `HTTP ${res.status}: invalid JSON` };
  }
  const obj = body as { ok?: boolean; description?: string };
  if (!res.ok || !obj.ok) {
    return {
      ok: false,
      description: obj.description ?? `HTTP ${res.status}`,
    };
  }
  return { ok: true };
}

export async function telegramGetMe(botToken: string): Promise<
  | { ok: true; username?: string }
  | { ok: false; description: string }
> {
  const url = `https://api.telegram.org/bot${botToken}/getMe`;
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, description: `HTTP ${res.status}: invalid JSON` };
  }
  const obj = body as {
    ok?: boolean;
    description?: string;
    result?: { username?: string };
  };
  if (!res.ok || !obj.ok) {
    return {
      ok: false,
      description: obj.description ?? `HTTP ${res.status}`,
    };
  }
  return { ok: true, username: obj.result?.username };
}

export async function telegramSendMessage(params: {
  botToken: string;
  chatId: string | number;
  text: string;
}): Promise<TelegramSendResult> {
  const { botToken, chatId, text } = params;
  const url = `https://api.telegram.org/bot${botToken}/sendMessage`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text }),
    signal: AbortSignal.timeout(30_000),
  });
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, description: `HTTP ${res.status}: invalid JSON` };
  }
  const obj = body as { ok?: boolean; description?: string };
  if (!res.ok || !obj.ok) {
    return {
      ok: false,
      description: obj.description ?? `HTTP ${res.status}`,
    };
  }
  return { ok: true };
}
