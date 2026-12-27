"use server";

import { rm } from "node:fs/promises";
import { join } from "node:path";
import { after } from "next/server";
import { getDb } from "@/lib/db";
import { MAX_PDF, readDraft, storePdf, type Draft } from "@/lib/draft";
import { mailReady, mayReceive, sendRequest, sendTicketMail } from "@/lib/mail";
import { getPoll, missingParts, UPLOAD_DIR } from "@/lib/polls";
import { findMember, getBoard, MAX_FILES, MIN_DAYS, ticketUrl } from "@/lib/board";

const PER_HOUR = 10;
const LINKS_PER_HOUR = 5;

// Sends a member of the Board the temporary link. The page is public, so the answer never tells who is on the Board.
export async function sendBoardLink(address: string): Promise<string | null> {
  const board = await getBoard();
  if (!board || !mailReady()) return "This does not work at the moment. Please try again later.";
  const email = String(address).trim().toLowerCase();
  after(async () => {
    if (!board.some((member) => member.email === email) || !mayReceive(email)) return;
    const db = getDb();
    const lastHour = new Date(Date.now() - 3_600_000);
    if ((await db.auditLog.count({ where: { action: "BOARD_LINK_SENT", actor: email, at: { gt: lastHour } } })) >= LINKS_PER_HOUR) return;
    try {
      await sendTicketMail(email, ticketUrl(email));
      await db.auditLog.create({ data: { actor: email, action: "BOARD_LINK_SENT" } });
    } catch (error) {
      console.error("Board link:", error instanceof Error ? error.message : error);
    }
  });
  return null;
}

// A request becomes a draft. Nothing goes out to voters until an administrator starts it.
export async function sendPollRequest(ticket: string, form: FormData): Promise<string | null> {
  const sender = await findMember(ticket);
  if (sender === null) return "The member database cannot be reached at the moment. Please try again later.";
  if (!sender?.office) return "Your personal link has expired. Please ask for a new one.";

  const db = getDb();
  const lastHour = new Date(Date.now() - 3_600_000);
  if ((await db.auditLog.count({ where: { action: "POLL_REQUESTED", at: { gt: lastHour } } })) >= PER_HOUR)
    return "There were many requests in the last hour. Please try again later.";
  const admins = await db.user.findMany({ where: { active: true }, orderBy: { id: "asc" }, select: { id: true, email: true } });
  if (admins.length === 0 || !mailReady()) return "Requests cannot be sent at the moment. Please contact the webmaster.";

  let draft: Draft;
  try {
    draft = JSON.parse(String(form.get("draft")));
  } catch {
    return "The form could not be read. Please reload the page.";
  }
  const values = await readDraft({ ...draft, anonymous: true }).catch(() => "The form could not be read. Please reload the page.");
  if (typeof values === "string") return values;
  const { poll, questions } = values;
  if (!poll.intro) return "Please explain what the poll is about.";
  if (!poll.endsAt || poll.endsAt.getTime() < Date.now() + (MIN_DAYS - 1) * 86_400_000) return `The last day to vote must be at least ${MIN_DAYS} days from today.`;
  if (poll.audience === "OFFICES" && poll.offices.length === 0) return "Please choose at least one office.";
  if (questions.length === 0) return "Please enter at least one question.";
  for (const [index, question] of questions.entries())
    if (!question.text || question.options.create.length < 2) return `Question ${index + 1} needs a text and at least two answers.`;

  const files = form.getAll("files").filter((file): file is File => file instanceof File && file.size > 0);
  if (files.length > MAX_FILES) return `Please attach at most ${MAX_FILES} files.`;
  if (files.reduce((sum, file) => sum + file.size, 0) > MAX_PDF) return "The files are larger than 20 MB together.";
  const stored: Exclude<Awaited<ReturnType<typeof storePdf>>, string>[] = [];
  const discard = async () => {
    for (const { storedName } of stored) await rm(join(UPLOAD_DIR, storedName), { force: true });
  };

  let id: number;
  try {
    for (const file of files) {
      const answer = await storePdf(file);
      if (typeof answer === "string") {
        await discard();
        return `${file.name}: ${answer}`;
      }
      stored.push(answer);
    }
    const created = await db.poll.create({
      data: { ...poll, createdById: admins[0].id, requestedBy: sender.office, questions: { create: questions }, documents: { create: stored } },
    });
    id = created.id;
    await db.auditLog.create({ data: { actor: sender.email, action: "POLL_REQUESTED", pollId: id, detail: sender.office } });
  } catch (error) {
    console.error("Poll request:", error instanceof Error ? error.message : error);
    await discard();
    return "The request could not be saved. Please try again.";
  }

  after(async () => {
    const saved = await getPoll(id);
    if (!saved || missingParts(saved).length > 0) return;
    for (const { to, copy } of [...admins.map(({ email }) => ({ to: email, copy: false })), { to: sender.email, copy: true }]) {
      if (!mayReceive(to)) continue;
      await sendRequest(to, saved, sender, copy).catch((error) => console.error("Request mail:", error instanceof Error ? error.message : error));
    }
  });
  return null;
}
