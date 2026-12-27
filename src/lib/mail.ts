import nodemailer, { type Transporter } from "nodemailer";
import { sha256, sign } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { longDate } from "@/lib/polls";
import { privacyText } from "@/lib/texts";

const store = globalThis as unknown as { pollsMailer?: Transporter; pollsSending?: Set<number> };
const sending = (store.pollsSending ??= new Set());

export const isTest = () => process.env.TEST_SYSTEM === "true";
export const mailReady = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.MAIL_FROM);
export const isSending = (pollId: number) => sending.has(pollId);

// On the test system mails go only to the addresses in MAIL_ALLOWLIST.
export function mayReceive(email: string): boolean {
  if (!isTest()) return true;
  return (process.env.MAIL_ALLOWLIST ?? "").toLowerCase().split(/[\s,;]+/).includes(email.toLowerCase());
}

// The link is calculated, not stored: a reminder can repeat it, and the database alone does not reveal it.
export function voteToken(pollId: number, email: string): string {
  const secret = process.env.LINK_SECRET;
  if (!secret || secret.length < 32) throw new Error("LINK_SECRET is missing or too short");
  return sign(`vote:${pollId}:${email}`, secret);
}
export const voteTokenHash = (pollId: number, email: string) => sha256(voteToken(pollId, email));
export const voteUrl = (pollId: number, email: string) => `${process.env.BASE_URL}/vote/${voteToken(pollId, email)}`;

function mailer(): Transporter {
  const port = Number(process.env.SMTP_PORT ?? 587);
  return (store.pollsMailer ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465 && process.env.SMTP_INSECURE !== "true",
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    pool: true,
    maxConnections: 1,
    connectionTimeout: 15_000,
    socketTimeout: 30_000,
  }));
}

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function buildMail(poll: { id: number; title: string; anonymous: boolean; endsAt: Date; documents: { title: string }[] }, email: string, reminder: boolean) {
  const url = voteUrl(poll.id, email);
  const lead = reminder
    ? "This is a friendly reminder. You have not voted yet in this poll of the European Board:"
    : "The European Board would like to hear your opinion in this poll:";
  const end = `You can vote until ${longDate(poll.endsAt)}.`;
  const personal = "This link is personal and works without a login. Please do not forward it. After the poll has ended, the same link shows you the result.";
  const papers = poll.documents.length > 0
    ? [`Documents to read, available on the poll page: ${poll.documents.map((d) => d.title).join(", ")}`]
    : [];
  return {
    subject: `${reminder ? "Reminder" : "Poll"}: ${poll.title}`,
    text: ["Dear Blue Knight,", lead, poll.title, ...papers, `Open the poll:\n${url}`, end, personal, privacyText(poll.anonymous), "If you have questions, just reply to this email.", "Blue Knights European Board"].join("\n\n"),
    html: mailHtml(poll.title, `Open until ${longDate(poll.endsAt)}`, ["Dear Blue Knight,", lead.replace(/:$/, "."), ...papers.map(escape)], "Open the poll", url, [
      personal,
      privacyText(poll.anonymous),
      "If you have questions, just reply to this email.",
      "Blue Knights European Board",
    ]),
  };
}

const SIGN = "background:#0b55a5;border-radius:14px;padding:6px";
const BODY = "font:17px/1.55 Overpass,'Segoe UI',Arial,sans-serif;color:#22282e";

// Built with tables, because many mail programs ignore modern layout.
function mailHtml(title: string, line: string, before: string[], button: string, url: string, after: string[]): string {
  const paragraphs = (parts: string[]) => parts.map((part) => `<p style="margin:0 0 14px">${part}</p>`).join("\n");
  return `<!DOCTYPE html><html lang="en"><body style="margin:0;background:#e8ecef">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#e8ecef"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:620px;background:#ffffff"><tr><td style="padding:22px;${BODY}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td bgcolor="#0b55a5" style="${SIGN}">
<div style="border:3px solid #ffffff;border-radius:10px;padding:18px 20px;color:#ffffff">
<div style="font-size:26px;line-height:1.2;font-weight:bold">${escape(title)}</div>
<div style="font-size:17px;padding-top:8px">${line}</div></div></td></tr></table>
<div style="height:22px"></div>
${paragraphs(before)}
${button && `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 22px"><tr><td bgcolor="#0b55a5" style="border-radius:8px">
<a href="${escape(url)}" style="display:inline-block;padding:15px 30px;font-size:19px;font-weight:bold;color:#ffffff;text-decoration:none">${button}</a></td></tr></table>`}
${paragraphs(after)}
${button && `<p style="margin:22px 0 0;padding-top:14px;border-top:1px solid #d3d9de;font-size:14px;color:#59636d;word-break:break-all">If the button does not work, copy this address into your browser:<br>${escape(url)}</p>`}
</td></tr></table></td></tr></table></body></html>`;
}

// Sends one mail after the other. Safe to call again: only open recipients are picked up.
export async function deliver(pollId: number, reminder: boolean): Promise<void> {
  if (sending.has(pollId)) return;
  sending.add(pollId);
  try {
    const db = getDb();
    const waiting = await db.participant.findMany({
      where: reminder
        ? { pollId, hasVoted: false, invitedAt: { not: null }, OR: [{ remindedAt: null }, { remindedAt: { lt: new Date(Date.now() - 86_400_000) } }] }
        : { pollId, invitedAt: null },
      select: { id: true, email: true },
      orderBy: { id: "asc" },
    });
    for (const { id, email } of waiting) {
      const person = await db.participant.findUnique({ where: { id }, select: { hasVoted: true, poll: { include: { documents: { orderBy: { id: "asc" } } } } } });
      const poll = person?.poll;
      if (!poll?.endsAt || poll.status !== "RUNNING" || poll.endsAt.getTime() < Date.now()) return;
      if (person?.hasVoted) continue;
      let mailError: string | null = null;
      if (!mayReceive(email)) mailError = "Blocked: address is not released on the test system";
      else
        try {
          const mail = buildMail({ ...poll, endsAt: poll.endsAt }, email, reminder);
          await mailer().sendMail({ from: process.env.MAIL_FROM, to: email, headers: { "Auto-Submitted": "auto-generated" }, ...mail });
        } catch (error) {
          mailError = String(error instanceof Error ? error.message : error).slice(0, 300);
        }
      const done = mailError ? {} : reminder ? { remindedAt: new Date() } : { invitedAt: new Date() };
      await db.participant.update({ where: { id }, data: { ...done, mailError } });
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  } finally {
    sending.delete(pollId);
  }
}

export async function sendApprovalMail(to: string, title: string, url: string): Promise<void> {
  await mailer().sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject: `Approval needed: ${title}`,
    text: [
      "Dear Chairman,",
      "A new poll is ready and waiting for your approval. Nothing is sent to anyone before you approve it.",
      title,
      `Read, approve or send it back:\n${url}`,
      "You do not need a login. This link is for you only, please do not forward it.",
      "Blue Knights European Board",
    ].join("\n\n"),
    html: mailHtml(title, "Waiting for your approval", ["Dear Chairman,", "A new poll is ready. Nothing is sent to anyone before you approve it."], "Read and approve", url, [
      "You do not need a login. This link is for you only, please do not forward it.",
      "Blue Knights European Board",
    ]),
  });
}

export async function sendRecord(to: string, title: string, id: number, pdf: Buffer, sha256: string): Promise<void> {
  const before = ["Hello,", "this poll is finished. The record is attached as a PDF. Please keep this email, it is the proof that the record was not changed later."];
  const after = [`SHA-256 checksum of the attached file:<br><span style="font-size:13px;word-break:break-all">${sha256}</span>`, "Blue Knights European Board"];
  await mailer().sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject: `Record: ${title}`,
    headers: { "Auto-Submitted": "auto-generated" },
    text: [...before, title, `SHA-256 checksum of the attached file:\n${sha256}`, "Blue Knights European Board"].join("\n\n"),
    html: mailHtml(title, `Record of poll no. ${id}`, before, "", "", after),
    attachments: [{ filename: `poll-${id}-record.pdf`, content: pdf, contentType: "application/pdf" }],
  });
}
