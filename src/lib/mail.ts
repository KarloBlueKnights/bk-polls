import nodemailer, { type Transporter } from "nodemailer";
import { sha256, sign } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { describeGroup } from "@/lib/groups";
import { longDate, type FullPoll } from "@/lib/polls";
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

// Built with tables and spacing on the cells only: the classic Outlook ignores it on other elements.
function mailHtml(title: string, line: string, before: string[], button: string, url: string, after: string[]): string {
  const font = "font-family:'Segoe UI',Roboto,Arial,sans-serif;";
  const table = (attributes: string, style = "") =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" ${attributes} style="border-collapse:separate;${style}">`;
  const gap = (height: number) => `<tr><td height="${height}" style="height:${height}px;font-size:1px;line-height:1px">&nbsp;</td></tr>`;
  const text = (parts: string[]) =>
    parts.map((part) => `<tr><td style="${font}font-size:16px;line-height:25px;color:#2b3138;padding:0 0 12px">${part}</td></tr>`).join("\n");
  return `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:0;background:#f4f5f6">
${table('width="100%" bgcolor="#f4f5f6"')}<tr><td align="center" style="padding:20px 10px">
${table('width="600"', "width:100%;max-width:600px;")}
<tr><td bgcolor="#1a3a6b" style="background:#1a3a6b;border-left:5px solid #d4a017;padding:14px 24px;${font}font-size:14px;line-height:20px;color:#ffffff">
<span style="font-size:18px;line-height:24px;font-weight:bold;color:#f0c040">Conference Polls</span><br>Blue Knights European Conference</td></tr>
<tr><td bgcolor="#ffffff" style="background:#ffffff;padding:26px 28px">
${table('width="100%"')}
<tr><td style="border-bottom:1px solid #dfe4ea;padding:0 0 14px;${font}">
<span style="font-size:22px;line-height:29px;font-weight:bold;color:#1a3a6b">${escape(title)}</span><br>
<span style="font-size:15px;line-height:24px;color:#5c6670">${line}</span></td></tr>
${gap(18)}
${text(before)}
${button && `<tr><td style="padding:6px 0 20px">${table("")}<tr><td align="center" bgcolor="#1a3a6b" style="background:#1a3a6b;border-radius:6px;mso-padding-alt:12px 26px">
<a href="${escape(url)}" style="display:inline-block;padding:12px 26px;mso-padding-alt:0;${font}font-size:16px;line-height:22px;font-weight:bold;color:#ffffff;text-decoration:none">${button}</a></td></tr></table></td></tr>`}
${text(after)}
${button && `${gap(6)}<tr><td style="border-top:1px solid #dfe4ea;padding:12px 0 0;${font}font-size:13px;line-height:19px;color:#5c6670">If the button does not work, copy this address into your browser:<br><a href="${escape(url)}" style="color:#1a3a6b;word-break:break-all">${escape(url)}</a></td></tr>`}
</table></td></tr></table></td></tr></table></body></html>`;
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

export const recordName = (id: number) => `poll-${id}${isTest() ? "-TEST" : ""}-record.pdf`;

export async function sendRecord(to: string, title: string, id: number, pdf: Buffer, sha256: string): Promise<void> {
  const before = ["Hello,", "this poll is finished. The record is attached as a PDF. Please keep this email, it is the proof that the record was not changed later."];
  const after = [`SHA-256 checksum of the attached file:<br><span style="font-size:13px;word-break:break-all">${sha256}</span>`, "Blue Knights European Board"];
  await mailer().sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject: `${isTest() ? "TEST, record" : "Record"}: ${title}`,
    headers: { "Auto-Submitted": "auto-generated" },
    text: [...before, title, `SHA-256 checksum of the attached file:\n${sha256}`, "Blue Knights European Board"].join("\n\n"),
    html: mailHtml(title, `Record of poll no. ${id}`, before, "", "", after),
    attachments: [{ filename: recordName(id), content: pdf, contentType: "application/pdf" }],
  });
}

export async function sendTicketMail(to: string, url: string): Promise<void> {
  const before = ["Hello,", "with this link you can request a new poll and see the results of finished polls."];
  const after = ["The link is personal and valid for 24 hours. Please do not forward it. If you did not ask for it, just ignore this email.", "Blue Knights European Board"];
  await mailer().sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject: "Your link to the polls of the European Board",
    headers: { "Auto-Submitted": "auto-generated" },
    text: [...before, url, ...after].join("\n\n"),
    html: mailHtml("European Board", "Your personal link", before, "Open the page", url, after),
  });
}

// The order for the webmaster, and the same text as a copy for the person who asked.
export async function sendRequest(to: string, poll: FullPoll, sender: { email: string; office: string | null }, copy: boolean): Promise<void> {
  const facts: [string, string][] = [
    ["Requested by", sender.office ?? sender.email],
    ["Target group", describeGroup(poll)],
    ["Last day to vote", poll.endsAt ? longDate(poll.endsAt) : ""],
    ["What it is about", poll.intro],
    ...poll.questions.map((question, index): [string, string] => [
      `Question ${index + 1}${question.multiple ? " (more than one answer)" : ""}`,
      [question.text, ...question.options.map((option) => `- ${option.text}`)].join("\n"),
    ]),
    ["Documents", poll.documents.map((document) => document.title).join(", ") || "none"],
  ];
  const lead = copy
    ? "thank you for your request. This is your copy. The webmaster sets up the poll and shows it to you before it goes out. To change something, just reply to this email."
    : "a member of the Board has requested a poll. It is already saved as a draft. To ask something, just reply to this email.";
  const url = copy ? "" : `${process.env.BASE_URL}/admin/polls/${poll.id}`;
  await mailer().sendMail({
    from: process.env.MAIL_FROM,
    to,
    replyTo: copy ? undefined : sender.email,
    subject: `${copy ? "Your poll request" : "Poll request"}: ${poll.title}`,
    text: ["Hello,", lead, poll.title, ...facts.map(([name, value]) => `${name}:\n${value}`), url].filter(Boolean).join("\n\n"),
    html: mailHtml(poll.title, copy ? "Copy of your request" : "New poll request", ["Hello,", lead], copy ? "" : "Open the draft", url,
      facts.map(([name, value]) => `<strong style="color:#1a3a6b">${escape(name)}</strong><br>${escape(value).replace(/\n/g, "<br>")}`)),
  });
}

export type OverviewLine = { title: string; eligible: number; voted: number; endsAt: Date };

export async function sendOverview(to: string, lines: OverviewLine[], everybody: boolean): Promise<void> {
  const url = `${process.env.BASE_URL}/admin`;
  const facts = lines.map(({ title, eligible, voted, endsAt }) => {
    const days = Math.ceil((endsAt.getTime() - Date.now()) / 86_400_000);
    return { title, text: `${voted} of ${eligible} have voted, ${days === 1 ? "1 day" : `${days} days`} left (open until ${longDate(endsAt)})` };
  });
  const heading = everybody ? "Everybody has voted" : "Votes so far";
  const closing = everybody
    ? "You do not need to send any more reminders. The result appears when the poll ends."
    : "This overview comes once a day, and only if somebody has voted since the last one.";
  await mailer().sendMail({
    from: process.env.MAIL_FROM,
    to,
    subject: everybody ? `Everybody has voted: ${lines[0].title}` : "Polls: votes so far",
    headers: { "Auto-Submitted": "auto-generated" },
    text: [heading, ...facts.map((fact) => `${fact.title}\n${fact.text}`), closing, url].join("\n\n"),
    html: mailHtml(heading, everybody ? escape(lines[0].title) : "Daily overview", facts.map((fact) => `<strong>${escape(fact.title)}</strong><br>${fact.text}`), "Open the administration", url, [closing]),
  });
}
