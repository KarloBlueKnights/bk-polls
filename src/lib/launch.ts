import { getRecipients, type Recipient } from "@/lib/compass";
import { getDb } from "@/lib/db";
import { mailReady, voteTokenHash } from "@/lib/mail";
import { getPoll, missingParts } from "@/lib/polls";

export async function launch(id: number, from: "DRAFT" | "PENDING_APPROVAL", voters: Recipient[], actor: string, detail: string): Promise<boolean> {
  const now = new Date();
  return getDb().$transaction(async (tx) => {
    const { count } = await tx.poll.updateMany({
      where: { id, status: from },
      data: { status: "RUNNING", startedAt: now, approvalNote: null, approvalTokenHash: null, ...(from === "PENDING_APPROVAL" ? { approvedAt: now } : {}) },
    });
    if (count === 0) return false;
    await tx.participant.createMany({ data: voters.map((voter) => ({ ...voter, pollId: id, tokenHash: voteTokenHash(id, voter.email) })) });
    await tx.auditLog.create({ data: { actor, action: "POLL_STARTED", pollId: id, detail } });
    return true;
  });
}

const NO_COMPASS = "The member database cannot be reached at the moment. Nothing was sent.";

// Common checks before a poll goes out. Returns the voters, or a text saying what is wrong.
export async function prepare(id: number, status: "DRAFT" | "PENDING_APPROVAL") {
  if (!process.env.BASE_URL || !mailReady()) return "Mail is not set up on this server yet.";
  const poll = await getPoll(id);
  if (!poll || poll.status !== status) return "This poll has changed in the meantime. Please reload the page.";
  const missing = missingParts(poll);
  if (missing.length > 0) return missing.join(" ");
  const recipients = await getRecipients(poll).catch((error) => {
    console.error("COMPASS:", error instanceof Error ? error.message : error);
    return null;
  });
  if (!recipients) return NO_COMPASS;
  if (recipients.people.length === 0) return "Nobody in this target group can be reached.";
  return { poll, people: recipients.people };
}
