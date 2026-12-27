"use server";

import { randomBytes } from "node:crypto";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { launch, prepare } from "@/lib/launch";
import { deliver, isSending, isTest, mailReady, mayReceive, sendApprovalMail, voteUrl } from "@/lib/mail";
import { getApprover } from "@/lib/compass";
import { sha256 as hashText } from "@/lib/crypto";
import { clean, readDraft, storePdf, type Draft } from "@/lib/draft";
import { getPoll, isOver, missingParts, UPLOAD_DIR } from "@/lib/polls";

export type Result = { ok: boolean; text: string };

const LOCKED: Result = { ok: false, text: "This poll is no longer a draft and cannot be changed." };
const fail = (text: string): Result => ({ ok: false, text });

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
  const values = await readDraft(draft);
  if (typeof values === "string") return fail(values);
  const saved = await getDb().$transaction(async (tx) => {
    // Only drafts match, so a poll that has been started can never be overwritten.
    const { count } = await tx.poll.updateMany({ where: { id, status: "DRAFT" }, data: values.poll });
    if (count === 0) return false;
    await tx.option.deleteMany({ where: { question: { pollId: id } } });
    await tx.question.deleteMany({ where: { pollId: id } });
    for (const question of values.questions) await tx.question.create({ data: { pollId: id, ...question } });
    await tx.auditLog.create({ data: { actor: user.email, action: "POLL_SAVED", pollId: id, detail: values.poll.title } });
    return true;
  });
  if (!saved) return LOCKED;
  revalidatePath("/admin", "layout");
  return { ok: true, text: "Saved." };
}

export async function addDocument(id: number, form: FormData): Promise<Result> {
  const user = await requireAdmin();
  const db = getDb();
  if (!(await db.poll.findFirst({ where: { id, status: "DRAFT" }, select: { id: true } }))) return LOCKED;
  const file = await storePdf(form.get("file"));
  if (typeof file === "string") return fail(file);
  await db.document.create({ data: { pollId: id, ...file } });
  await db.auditLog.create({ data: { actor: user.email, action: "DOCUMENT_ADDED", pollId: id, detail: `${file.title} ${file.sha256}` } });
  revalidatePath(`/admin/polls/${id}`);
  return { ok: true, text: `Attached: ${file.title}` };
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
