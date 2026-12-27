"use server";

import { after } from "next/server";
import { sha256 } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { launch, prepare } from "@/lib/launch";
import { deliver } from "@/lib/mail";

type Answer = { error?: string; done?: string };
const GONE = "This link is no longer valid. The poll was approved, sent back or withdrawn in the meantime.";

const find = (token: string) =>
  getDb().poll.findFirst({ where: { approvalTokenHash: sha256(String(token)), status: "PENDING_APPROVAL" }, select: { id: true, approvedByEmail: true } });

export async function approve(token: string): Promise<Answer> {
  const poll = await find(token);
  if (!poll) return { error: GONE };
  const ready = await prepare(poll.id, "PENDING_APPROVAL");
  if (typeof ready === "string") return { error: ready };
  const count = ready.people.length;
  if (!(await launch(poll.id, "PENDING_APPROVAL", ready.people, poll.approvedByEmail ?? "approver", `Approved, ${count} voters`))) return { error: GONE };
  after(() => deliver(poll.id, false));
  return { done: `Thank you. The poll is approved and ${count} invitations are being sent.` };
}

export async function sendBack(token: string, comment: string): Promise<Answer> {
  const poll = await find(token);
  if (!poll) return { error: GONE };
  const approvalNote = String(comment).trim().slice(0, 1000);
  if (!approvalNote) return { error: "Please say what should be changed." };
  const db = getDb();
  const { count } = await db.poll.updateMany({
    where: { id: poll.id, status: "PENDING_APPROVAL" },
    data: { status: "DRAFT", approvalNote, approvalTokenHash: null, approvedByEmail: null },
  });
  if (count === 0) return { error: GONE };
  await db.auditLog.create({ data: { actor: poll.approvedByEmail ?? "approver", action: "APPROVAL_DECLINED", pollId: poll.id, detail: approvalNote } });
  return { done: "The poll was sent back with your comment. Nothing was sent to the voters." };
}
