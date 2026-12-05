// Telegram sender for embr alerts. The bot token and chat id come from the environment
// (EMBR_TELEGRAM_TOKEN, EMBR_TELEGRAM_CHAT; the box reads them from /etc/embr/embr-alerts.env) or,
// on the Mac, from the Keychain (embr.telegram-alert-token / embr.telegram-alert-chat). The token
// is never logged: errors are reported with the URL path redacted.
//
//   bun ops/alerts/notify.ts "text"          send one message (exit 1 when it did not arrive)

import { keychain } from "../../apps/reader/src/config";

export interface TelegramCreds {
  token: string;
  chat: string;
}

export function telegramCreds(env: Record<string, string | undefined> = process.env): TelegramCreds | null {
  const token = env.EMBR_TELEGRAM_TOKEN || keychain("embr.telegram-alert-token", "token");
  const chat = env.EMBR_TELEGRAM_CHAT || keychain("embr.telegram-alert-chat", "chat");
  return token && chat ? { token, chat } : null;
}

/** Send one plain-text message. Returns the Telegram message id, or throws (token never in the error). */
export async function sendTelegram(text: string, creds: TelegramCreds | null = telegramCreds()): Promise<number> {
  if (!creds) throw new Error("no Telegram creds (EMBR_TELEGRAM_TOKEN/EMBR_TELEGRAM_CHAT or Keychain)");
  let last = "";
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${creds.token}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: creds.chat, text: text.slice(0, 4000), disable_web_page_preview: true }),
        signal: AbortSignal.timeout(15_000),
      });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; description?: string; result?: { message_id: number } };
      if (r.ok && j.ok && j.result) return j.result.message_id;
      last = `telegram ${r.status} ${j.description ?? ""}`.trim();
    } catch (e) {
      last = `telegram request failed: ${String((e as Error).message).replace(/bot[0-9]+:[A-Za-z0-9_-]+/g, "bot<redacted>")}`;
    }
    await new Promise((res) => setTimeout(res, 2000 * (attempt + 1)));
  }
  throw new Error(last);
}

if (import.meta.main) {
  const text = process.argv.slice(2).join(" ").trim();
  if (!text) {
    console.error('usage: bun ops/alerts/notify.ts "text"');
    process.exit(2);
  }
  try {
    const id = await sendTelegram(text);
    console.log(`sent (message ${id})`);
  } catch (e) {
    console.error(String((e as Error).message));
    process.exit(1);
  }
}
