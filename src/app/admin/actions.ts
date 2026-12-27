"use server";

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { launch, prepare } from "@/lib/launch";
import { deliver, isSending, isTest, mailReady, mayReceive, sendApprovalMail, voteUrl } from "@/lib/mail";
import { getApprover, getCountries } from "@/lib/compass";
import { sha256 as hashText } from "@/lib/crypto";
import { AUDIENCES, OFFICES, type AudienceKey } from "@/lib/groups";
import { endOfDay, getPoll, isOver, missingParts, UPLOAD_DIR } from "@/lib/polls";

export type Draft = {
  title: string;
  intro: string;
  audience: AudienceKey;
  offices: string[];
  countries: string[];
  anonymous: boolean;
  endDay: string;
  questions: { text: string; multiple: boolean; answers: string }[];
};
export type Result = { ok: boolean; text: string };

const MAX_PDF = 20 * 1024 * 1024;
const LOCKED: Result = { ok: false, text: "This poll is no longer a draft and cannot be changed." };
const fail = (text: string): Result => ({ ok: false, text });
const clean = (value: unknown, max: number) => String(value ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);

export async function createPoll(form: FormData) {
  const user = await requireAdmin();
  const title = clean(form.get("title"), 200);
  if (!title) redirect("/admin");
  const db = getDb();
  const poll = await db.poll.create({ 
    data: {
      title,
      intro: "",
      audience: "BOARD",
      createdById: user.id,
      questions: {
        create: { text: "", options: { create: ["Yes", "No", "Abstain"].map((text, sortOrder) => ({ text, sortOrder })) } },
      },
    },
  });
  await db.auditLog.create({ data: { actor: user.email, action: "POLL_CREATED", pollId: poll.id, detail: title } });
  redirect(`/admin/polls/${poll.id}`);
}

export async function savePoll(id: number, draft: Draft): Promise<Result> {
  const user = await requireAdmin();
  const title = clean(draft.title, 200);
  if (!title) return fail("Please enter a title.");
  if (!Object.hasOwn(AUDIENCES, draft.audience)) return fail("Unknown target group.");
  const endsAt = draft.endDay ? endOfDay(String(draft.endDay)) : null;
  if (draft.endDay && !endsAt) return fail("The end date is not valid.");
  if (!Array.isArray(draft.questions) || draft.questions.length > 30) return fail("A poll can have up to 30 questions.");

  const questions = draft.questions.map((question) => ({
    text: clean(question.text, 1000),
    multiple: question.multiple === true,
    answers: clean(question.answers, 10_000).split("\n").map((line) => line.trim().slice(0, 300)).filter(Boolean),
  }));
  for (const [index, { answers }] of questions.entries()) {
    if (answers.length > 20) return fail(`Question ${index + 1} has more than 20 answers.`);
    if (new Set(answers.map((a) => a.toLowerCase())).size !== answers.length)
      return fail(`Question ${index + 1} contains the same answer twice.`);
  }
  const texts = (value: unknown) => (Array.isArray(value) ? [...new Set(value.map(String))] : []);
  const offices = draft.audience === "OFFICES" ? texts(draft.offices).filter((office) => Object.hasOwn(OFFICES, office)) : [];
  const countries = draft.audience === "BOARD" ? [] : texts(draft.countries);
  if (countries.length > 0) {
    const known = new Set((await getCountries().catch(() => [])).map((country) => country.id));
    if (!countries.every((id) => known.has(id))) return fail("The countries could not be checked in the member database. Please try again.");
  }

  const saved = await getDb().$transaction(async (tx) => {
    // Only drafts match, so a poll that has been started can never be overwritten.
    const { count } = await tx.poll.updateMany({
      where: { id, status: "DRAFT" },
      data: {
        title,
        intro: clean(draft.intro, 20_000),
        audience: draft.audience,
        offices,
        countries,
        anonymous: draft.audience === "ALL_MEMBERS" || draft.anonymous !== false,
        endsAt,
      },
    });
    if (count === 0) return false;
    await tx.option.deleteMany({ where: { question: { pollId: id } } });
    await tx.question.deleteMany({ where: { pollId: id } });
    for (const [sortOrder, question] of questions.entries()) {
      await tx.question.create({
        data: {
          pollId: id,
          sortOrder,
          text: question.text,
          multiple: question.multiple,
          options: { create: question.answers.map((text, index) => ({ text, sortOrder: index })) },
        },
      });
    }
    await tx.auditLog.create({ data: { actor: user.email, action: "POLL_SAVED", pollId: id, detail: title } });
    return true;
  });
  if (!saved) return LOCKED;
  revalidatePath("/admin", "layout");
  return { ok: true, text: "Saved." };
}

export async function addDocument(id: number, form: FormData): Promise<Result> {
  const user = await requireAdmin();
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("Please choose a PDF file.");
  if (file.size > MAX_PDF) return fail("The file is larger than 20 MB.");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") return fail("Only PDF files are allowed.");
  const db = getDb();
  if (!(await db.poll.findFirst({ where: { id, status: "DRAFT" }, select: { id: true } }))) return LOCKED;

  const title = clean(file.name.replace(/\.pdf$/i, ""), 200) || "Document";
  const storedName = `${randomUUID()}.pdf`;
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  await mkdir(UPLOAD_DIR, { recursive: true, mode: 0o700 });
  await writeFile(join(UPLOAD_DIR, storedName), bytes, { mode: 0o600 });
  await db.document.create({ data: { pollId: id, title, storedName, size: bytes.length, sha256 } });
  await db.auditLog.create({ data: { actor: user.email, action: "DOCUMENT_ADDED", pollId: id, detail: `${title} ${sha256}` } });
  revalidatePath(`/admin/polls/${id}`);
  return { ok: true, text: `Attached: ${title}` };
}

export async function renameDocument(documentId: number, name: string): Promise<Result> {
  const user = await requireAdmin();
  const title = clean(name, 200);
  if (!title) return fail("Please enter a name.");
  const db = getDb();
  const document = await db.document.findFirst({ where: { id: documentId, poll: { status: "DRAFT" } } });
  if (!document) return LOCKED;
  await db.document.update({ where: { id: document.id }, data: { title } });
  await db.auditLog.create({
    data: { actor: user.email, action: "DOCUMENT_RENAMED", pollId: document.pollId, detail: `${document.title} -> ${title}` },
  });
  revalidatePath(`/admin/polls/${document.pollId}`);
  return { ok: true, text: "Name saved." };
}

export async function removeDocument(documentId: number): Promise<Result> {
  const user = await requireAdmin();
  const db = getDb();
  const document = await db.document.findFirst({ where: { id: documentId, poll: { status: "DRAFT" } } });
  if (!document) return LOCKED;
  await db.document.delete({ where: { id: document.id } });
  await rm(join(UPLOAD_DIR, document.storedName), { force: true });
  await db.auditLog.create({ data: { actor: user.email, action: "DOCUMENT_REMOVED", pollId: document.pollId, detail: document.title } });
  revalidatePath(`/admin/polls/${document.pollId}`);
  return { ok: true, text: `Removed: ${document.title}` };
}

export async function deletePoll(id: number): Promise<Result> {
  const user = await requireAdmin();
  const files = await getDb().$transaction(async (tx) => {
    const poll = await tx.poll.findFirst({ where: { id, status: "DRAFT" }, include: { documents: true } });
    if (!poll) return null;
    await tx.option.deleteMany({ where: { question: { pollId: id } } });
    await tx.question.deleteMany({ where: { pollId: id } });
    await tx.document.deleteMany({ where: { pollId: id } });
    await tx.poll.delete({ where: { id } });
    await tx.auditLog.create({ data: { actor: user.email, action: "POLL_DELETED", pollId: id, detail: poll.title } });
    return poll.documents.map((document) => document.storedName);
  });
  if (!files) return LOCKED;
  for (const name of files) await rm(join(UPLOAD_DIR, name), { force: true });
  revalidatePath("/admin", "layout");
  redirect("/admin");
}

type StartAnswer = { error?: string; links?: { email: string; url: string }[] };

export async function startTestPoll(id: number, emails: string, withMail: boolean): Promise<StartAnswer> {
  const user = await requireAdmin();
  if (!isTest()) return { error: "This is only possible on the test system." };
  if (!process.env.BASE_URL) return { error: "BASE_URL is not set on the server, so no links can be created." };
  if (withMail && !mailReady()) return { error: "Mail is not set up on this server yet." };
  const list = [...new Set(clean(emails, 20_000).toLowerCase().split(/[\s,;]+/).filter(Boolean))];
  if (list.length === 0) return { error: "Please enter at least one email address." };
  const wrong = list.find((email) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
  if (wrong) return { error: `Not a valid email address: ${wrong}` };
  const blocked = withMail ? list.filter((email) => !mayReceive(email)) : [];
  if (blocked.length > 0) return { error: `Not released for mails from the test system: ${blocked.join(", ")}` };
  const poll = await getPoll(id);
  if (!poll || poll.status !== "DRAFT") return { error: LOCKED.text };
  const missing = missingParts(poll);
  if (missing.length > 0) return { error: missing.join(" ") };

  const voters = list.map((email) => ({ email, office: null, chapter: null, country: null }));
  if (!(await launch(id, "DRAFT", voters, user.email, `Test, ${voters.length} voters, ${withMail ? "with" : "without"} mail`))) return { error: LOCKED.text };
  if (withMail) after(() => deliver(id, false));
  return { links: list.map((email) => ({ email, url: voteUrl(id, email) })) };
}

// Board polls start at once. For every other poll the Chairman gets a personal approval link.
export async function submitPoll(id: number): Promise<string | null> {
  const user = await requireAdmin();
  const ready = await prepare(id, "DRAFT");
  if (typeof ready === "string") return ready;
  if (ready.poll.audience === "BOARD") {
    if (!(await launch(id, "DRAFT", ready.people, user.email, `Board, ${ready.people.length} voters`))) return LOCKED.text;
    after(() => deliver(id, false));
    revalidatePath("/admin", "layout");
    return null;
  }

  const approver = await getApprover().catch(() => null);
  if (!approver) return "The Chairman was not found in the member database.";
  if (!mayReceive(approver)) return `Not released for mails from the test system: ${approver}`;
  const token = randomBytes(32).toString("base64url");
  const db = getDb();
  const { count } = await db.poll.updateMany({
    where: { id, status: "DRAFT" },
    data: { status: "PENDING_APPROVAL", approvalNote: null, approvalTokenHash: hashText(token), approvedByEmail: approver },
  });
  if (count === 0) return LOCKED.text;
  try {
    await sendApprovalMail(approver, ready.poll.title, `${process.env.BASE_URL}/approve/${token}`);
  } catch (error) {
    console.error("Approval mail:", error instanceof Error ? error.message : error);
    await db.poll.updateMany({ where: { id, status: "PENDING_APPROVAL" }, data: { status: "DRAFT", approvalTokenHash: null, approvedByEmail: null } });
    return "The mail to the Chairman could not be sent. The poll is still a draft.";
  }
  await db.auditLog.create({ data: { actor: user.email, action: "APPROVAL_REQUESTED", pollId: id, detail: approver } });
  revalidatePath("/admin", "layout");
  return null;
}

export async function withdrawPoll(id: number): Promise<string | null> {
  const user = await requireAdmin();
  const { count } = await getDb().poll.updateMany({
    where: { id, status: "PENDING_APPROVAL" },
    data: { status: "DRAFT", approvalTokenHash: null, approvedByEmail: null },
  });
  if (count === 0) return "This poll is not waiting for approval.";
  await getDb().auditLog.create({ data: { actor: user.email, action: "APPROVAL_WITHDRAWN", pollId: id } });
  revalidatePath("/admin", "layout");
  return null;
}

export async function sendMails(id: number, reminder: boolean): Promise<void> {
  const user = await requireAdmin();
  const poll = await getDb().poll.findUnique({ where: { id } });
  if (!poll || poll.status !== "RUNNING" || isOver(poll) || !mailReady() || isSending(id)) return;
  await getDb().auditLog.create({ data: { actor: user.email, action: reminder ? "REMINDER_SENT" : "INVITATIONS_SENT", pollId: id } });
  after(() => deliver(id, reminder));
}

export async function cancelPoll(id: number, reason: string): Promise<string | null> {
  const user = await requireAdmin();
  const cancelReason = clean(reason, 1000);
  if (!cancelReason) return "Please enter a reason.";
  const db = getDb();
  const { count } = await db.poll.updateMany({
    where: { id, status: "RUNNING", endsAt: { gt: new Date() } },
    data: { status: "CANCELLED", closedAt: new Date(), cancelReason },
  });
  if (count === 0) return "This poll is not running.";
  await db.auditLog.create({ data: { actor: user.email, action: "POLL_CANCELLED", pollId: id, detail: cancelReason } });
  revalidatePath("/admin", "layout");
  return null;
}

export async function endTestPoll(id: number): Promise<void> {
  const user = await requireAdmin();
  if (process.env.TEST_SYSTEM !== "true") return;
  const db = getDb();
  const { count } = await db.poll.updateMany({ where: { id, status: "RUNNING" }, data: { endsAt: new Date() } });
  if (count > 0) await db.auditLog.create({ data: { actor: user.email, action: "POLL_ENDED_TEST", pollId: id } });
  revalidatePath("/admin", "layout");
}
