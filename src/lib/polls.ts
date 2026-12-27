import { join } from "node:path";
import { getDb } from "@/lib/db";

export const STATUS = {
  DRAFT: "Draft",
  PENDING_APPROVAL: "Waiting",
  RUNNING: "Running",
  CLOSED: "Closed",
  CANCELLED: "Cancelled",
} as const;

export const UPLOAD_DIR = join(process.cwd(), "uploads");
const ZONE = "Europe/Berlin";

// 23:59:59 Berlin time on the given day (YYYY-MM-DD), summer time included.
export function endOfDay(day: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const utc = new Date(`${day}T23:59:59Z`);
  if (Number.isNaN(utc.getTime()) || utc.toISOString().slice(0, 10) !== day) return null;
  const local = new Date(`${utc.toLocaleString("sv-SE", { timeZone: ZONE }).replace(" ", "T")}Z`);
  return new Date(utc.getTime() - (local.getTime() - utc.getTime()));
}

export const dayOf = (date: Date | null) => (date ? date.toLocaleDateString("sv-SE", { timeZone: ZONE }) : "");

export const longDate = (date: Date) =>
  `${date.toLocaleString("en-GB", { timeZone: ZONE, dateStyle: "long", timeStyle: "short" })} (Berlin time)`;

export function getPoll(id: number) {
  if (!Number.isInteger(id) || id < 1 || id > 2_147_483_647) return Promise.resolve(null);
  return getDb().poll.findUnique({
    where: { id },
    include: {
      questions: { orderBy: { sortOrder: "asc" }, include: { options: { orderBy: { sortOrder: "asc" } } } },
      documents: { orderBy: { id: "asc" } },
    },
  });
}
export type FullPoll = NonNullable<Awaited<ReturnType<typeof getPoll>>>;

// Everything that still has to be filled in before the poll can go out.
export function missingParts(poll: FullPoll): string[] {
  const missing: string[] = [];
  if (!poll.intro) missing.push("The introduction is empty.");
  if (!poll.endsAt) missing.push("The end date is missing.");
  else if (poll.endsAt.getTime() < Date.now()) missing.push("The end date is in the past.");
  if (poll.audience === "OFFICES" && poll.offices.length === 0) missing.push("No chapter office is chosen.");
  if (poll.questions.length === 0) missing.push("There is no question.");
  poll.questions.forEach((question, index) => {
    if (!question.text) missing.push(`Question ${index + 1} has no text.`);
    if (question.options.length < 2) missing.push(`Question ${index + 1} needs at least two answers.`);
  });
  return missing;
}

export const isOver = (poll: { status: string; endsAt: Date | null }) =>
  poll.status === "CLOSED" || (poll.status === "RUNNING" && poll.endsAt !== null && poll.endsAt.getTime() < Date.now());

// The same rule applies to voters and administrators: final results after the end,
// interim results only for larger groups and only from interimMin votes onwards.
export async function getResults(poll: FullPoll) {
  const db = getDb();
  const eligible = await db.participant.count({ where: { pollId: poll.id } });
  const voted = await db.participant.count({ where: { pollId: poll.id, hasVoted: true } });
  const over = isOver(poll);
  const visible = over || (poll.status === "RUNNING" && poll.audience !== "BOARD" && voted >= poll.interimMin);
  const questions = visible
    ? poll.questions.map((q) => ({ id: q.id, text: q.text, options: q.options.map((o) => ({ id: o.id, text: o.text, votes: o.votes })) }))
    : [];
  return { eligible, voted, over, visible, questions };
}
export type Results = Awaited<ReturnType<typeof getResults>>;
