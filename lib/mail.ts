// Email transport (SMTP via nodemailer). Configure with:
//   SMTP_HOST, SMTP_PORT (default 587), SMTP_USER, SMTP_PASS, SMTP_SECURE ("true" for 465),
//   MAIL_FROM (e.g. "Edstellar TNA <no-reply@edstellar.com>"), APP_URL (public base URL for links).
// Without SMTP_HOST, mail is not sent: it is printed to the server console (dev) so the links can
// still be used, and the result says `delivered: false`.
import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

export interface MailInput {
  to: string;
  subject: string;
  text: string;
  html?: string;
}
export interface MailResult {
  delivered: boolean;
  error?: string;
}

const g = globalThis as unknown as { __tnaMailer?: Transporter | null };

function transporter(): Transporter | null {
  if (g.__tnaMailer !== undefined) return g.__tnaMailer;
  const host = process.env.SMTP_HOST;
  if (!host) return (g.__tnaMailer = null);
  const port = Number(process.env.SMTP_PORT || 587);
  g.__tnaMailer = nodemailer.createTransport({
    host,
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || "" } : undefined,
  });
  return g.__tnaMailer;
}

export function mailConfigured(): boolean {
  return !!process.env.SMTP_HOST;
}

export async function sendMail(m: MailInput): Promise<MailResult> {
  const t = transporter();
  if (!t) {
    console.log(`\n[mail:not-sent — SMTP_HOST not set] To: ${m.to}\nSubject: ${m.subject}\n${m.text}\n`);
    return { delivered: false, error: "Email is not configured (SMTP_HOST)." };
  }
  try {
    await t.sendMail({
      from: process.env.MAIL_FROM || process.env.SMTP_USER || "no-reply@edstellar.com",
      to: m.to,
      subject: m.subject,
      text: m.text,
      html: m.html,
    });
    return { delivered: true };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error(`[mail] failed to send to ${m.to}: ${error}`);
    return { delivered: false, error };
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A simple branded email with one call-to-action button. */
export function actionEmail(o: { heading: string; lines: string[]; cta: string; link: string; foot?: string }): { text: string; html: string } {
  const text = [o.heading, "", ...o.lines, "", `${o.cta}: ${o.link}`, ...(o.foot ? ["", o.foot] : [])].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f6f4ef;font-family:Arial,Helvetica,sans-serif;color:#1d2433">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #e4e0d6;border-radius:12px">
<tr><td style="padding:28px 32px 8px"><div style="font-family:Georgia,serif;font-size:20px;font-weight:bold">Edstellar</div><div style="font-size:12px;color:#6b7280">TNA / TNI Engine</div></td></tr>
<tr><td style="padding:12px 32px 4px"><h2 style="font-family:Georgia,serif;font-size:19px;margin:0 0 12px">${esc(o.heading)}</h2>
${o.lines.map((l) => `<p style="font-size:14px;line-height:1.55;margin:0 0 10px">${esc(l)}</p>`).join("")}
<p style="margin:20px 0"><a href="${esc(o.link)}" style="background:#1f3a5f;color:#fff;text-decoration:none;padding:11px 18px;border-radius:8px;font-size:14px;display:inline-block">${esc(o.cta)}</a></p>
<p style="font-size:12px;color:#6b7280;word-break:break-all">Or paste this link into your browser: ${esc(o.link)}</p>
${o.foot ? `<p style="font-size:12px;color:#6b7280">${esc(o.foot)}</p>` : ""}</td></tr>
<tr><td style="padding:8px 32px 24px"></td></tr></table></td></tr></table></body></html>`;
  return { text, html };
}

/** Public base URL for links in emails: APP_URL, else the current request's origin. */
export async function appOrigin(): Promise<string> {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, "");
  try {
    const { headers } = await import("next/headers");
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto") ?? (host?.startsWith("localhost") || host?.startsWith("127.") ? "http" : "https");
    if (host) return `${proto}://${host}`;
  } catch {
    /* outside a request */
  }
  return "http://localhost:3001";
}
