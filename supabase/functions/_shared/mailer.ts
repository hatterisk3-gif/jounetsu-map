/**
 * 共有メール送信ヘルパー (Supabase Edge Functions)
 * order-mailer と同じ Secrets (RESEND_API_KEY / MAIL_FROM または SMTP_USER / SMTP_PASS) を利用する。
 */

const SMTP_TIMEOUT_MS = 25000;

export type MailProvider =
  | { kind: "smtp"; host: string; port: number; user: string; pass: string; from: string }
  | { kind: "resend"; apiKey: string; from: string };

export interface MailMessage {
  fromName: string;
  to: string[];
  cc?: string[];
  replyTo?: string;
  subject: string;
  text: string;
}

function env(name: string): string {
  return Deno.env.get(name)?.trim() || "";
}

export function extractAddr(s: string): string {
  const m = String(s || "").match(/<([^>]+)>/);
  return (m ? m[1] : String(s || "")).trim();
}

export function oneLine(s: unknown, max = 200): string {
  return String(s ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export function resolveMailProvider(): MailProvider | null {
  const mailFrom = env("MAIL_FROM");
  const resendKey = env("RESEND_API_KEY");
  if (resendKey && mailFrom) return { kind: "resend", apiKey: resendKey, from: mailFrom };

  const user = env("SMTP_USER");
  const passRaw = env("SMTP_PASS");
  if (!user || !passRaw) return null;
  const host = env("SMTP_HOST") || "smtp.gmail.com";
  const port = Number(env("SMTP_PORT") || 465) || 465;
  const pass = /gmail\.com$/i.test(host) ? passRaw.replace(/\s+/g, "") : passRaw;
  return { kind: "smtp", host, port, user, pass, from: extractAddr(mailFrom) || user };
}

function encodeHeaderText(s: string): string {
  const clean = s.replace(/[\r\n]+/g, " ");
  if (/^[\x20-\x7e]*$/.test(clean)) return clean;
  const enc = new TextEncoder();
  const words: string[] = [];
  let cur = "";
  for (const ch of clean) {
    if (cur && enc.encode(cur + ch).length > 42) {
      words.push(cur);
      cur = ch;
    } else {
      cur += ch;
    }
  }
  if (cur) words.push(cur);
  return words.map((w) => `=?UTF-8?B?${bytesToBase64(enc.encode(w))}?=`).join("\r\n ");
}

function formatAddress(name: string, addr: string): string {
  const n = name.replace(/[\r\n"\\<>]+/g, " ").trim();
  if (!n) return `<${addr}>`;
  if (/^[\x20-\x7e]*$/.test(n)) return `"${n}" <${addr}>`;
  return `${encodeHeaderText(n)} <${addr}>`;
}

function buildMime(fromAddr: string, mail: MailMessage): string {
  const domain = fromAddr.split("@")[1] || "passionmap.local";
  const ccList = mail.cc || [];
  const headers = [
    `From: ${formatAddress(mail.fromName, fromAddr)}`,
    `To: ${mail.to.join(", ")}`,
    ccList.length ? `Cc: ${ccList.join(", ")}` : "",
    mail.replyTo ? `Reply-To: ${mail.replyTo}` : "",
    `Subject: ${encodeHeaderText(mail.subject)}`,
    `Date: ${new Date().toUTCString().replace(/GMT$/, "+0000")}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ].filter(Boolean);
  const body64 = bytesToBase64(new TextEncoder().encode(mail.text.replace(/\r?\n/g, "\r\n")));
  const bodyLines = body64.match(/.{1,76}/g) || [""];
  return headers.join("\r\n") + "\r\n\r\n" + bodyLines.join("\r\n");
}

async function writeAll(conn: Deno.Conn, data: Uint8Array) {
  let off = 0;
  while (off < data.length) off += await conn.write(data.subarray(off));
}

async function smtpSend(cfg: Extract<MailProvider, { kind: "smtp" }>, mail: MailMessage): Promise<{ id: string }> {
  const conn = await Deno.connectTls({ hostname: cfg.host, port: cfg.port });
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const chunk = new Uint8Array(4096);
  let buf = "";
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      conn.close();
    } catch {
      // 既に閉じている
    }
  }, SMTP_TIMEOUT_MS);

  const readReply = async (): Promise<{ code: number; text: string }> => {
    const lines: string[] = [];
    while (true) {
      const nl = buf.indexOf("\r\n");
      if (nl < 0) {
        const n = await conn.read(chunk);
        if (n === null) throw new Error("SMTPサーバーとの接続が切れました");
        buf += dec.decode(chunk.subarray(0, n), { stream: true });
        continue;
      }
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 2);
      lines.push(line);
      if (/^\d{3}(?: |$)/.test(line)) return { code: Number(line.slice(0, 3)), text: lines.join("\n") };
    }
  };

  const command = async (line: string, expect: number[], label?: string) => {
    await writeAll(conn, enc.encode(line + "\r\n"));
    const r = await readReply();
    if (!expect.includes(r.code)) {
      if (r.code === 535) {
        throw new Error("SMTP の認証に失敗しました（SMTP_USER / SMTP_PASS を確認してください。Gmail はアプリパスワードが必要です）");
      }
      throw new Error(`SMTP ${label || line.split(" ")[0]} エラー: ${r.text.slice(0, 200)}`);
    }
    return r;
  };

  try {
    const greet = await readReply();
    if (greet.code !== 220) throw new Error(`SMTP 接続エラー: ${greet.text.slice(0, 200)}`);
    await command("EHLO passionmap.local", [250]);
    await command(`AUTH PLAIN ${bytesToBase64(enc.encode(`\u0000${cfg.user}\u0000${cfg.pass}`))}`, [235], "AUTH");
    await command(`MAIL FROM:<${cfg.from}>`, [250]);
    for (const rcpt of [...mail.to, ...(mail.cc || [])]) {
      await command(`RCPT TO:<${rcpt}>`, [250, 251]);
    }
    await command("DATA", [354]);
    const raw = buildMime(cfg.from, mail)
      .split("\r\n")
      .map((l) => (l.startsWith(".") ? "." + l : l))
      .join("\r\n");
    const done = await command(raw + "\r\n.", [250], "DATA");
    try {
      await command("QUIT", [221]);
    } catch {
      // 送信は完了している
    }
    return { id: oneLine(done.text.replace(/^250[ -]/, ""), 120) };
  } catch (err) {
    if (timedOut) throw new Error("SMTP サーバーの応答がタイムアウトしました");
    throw err;
  } finally {
    clearTimeout(timer);
    try {
      conn.close();
    } catch {
      // 既に閉じている
    }
  }
}

async function resendSend(cfg: Extract<MailProvider, { kind: "resend" }>, mail: MailMessage): Promise<{ id: string }> {
  const fromAddr = extractAddr(cfg.from);
  const fromName = mail.fromName.replace(/[\r\n"<>]+/g, " ").trim();
  const ccList = mail.cc || [];
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: fromName ? `${fromName} <${fromAddr}>` : fromAddr,
      to: mail.to,
      cc: ccList.length ? ccList : undefined,
      reply_to: mail.replyTo || undefined,
      subject: mail.subject,
      text: mail.text,
    }),
  });
  const j = await res.json().catch(() => ({})) as Record<string, unknown>;
  if (!res.ok) throw new Error(`メール送信APIエラー (${res.status}): ${oneLine(j.message || j.name || "", 200)}`);
  return { id: String(j.id || "") };
}

export function sendMail(provider: MailProvider, mail: MailMessage): Promise<{ id: string }> {
  return provider.kind === "smtp" ? smtpSend(provider, mail) : resendSend(provider, mail);
}
