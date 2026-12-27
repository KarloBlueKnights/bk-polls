"use server";

import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { findParticipant } from "@/lib/vote";
import { getPoll, isOver } from "@/lib/polls";

export async function castVote(token: string, chosen: number[]): Promise<string | null> {
  const participant = await findParticipant(String(token));
  const poll = participant && (await getPoll(participant.pollId));
  if (!participant || !poll) return "This link is not valid.";
  if (participant.hasVoted) return "You have already voted.";
  if (poll.status !== "RUNNING" || isOver(poll)) return "This poll has ended.";
  if (!Array.isArray(chosen)) return "Please answer every question.";

  const picked = new Set(chosen);
  const valid: number[] = [];
  for (const question of poll.questions) {
    const answers = question.options.filter((option) => picked.has(option.id)).map((option) => option.id);
    if (answers.length === 0 || (!question.multiple && answers.length > 1)) return "Please answer every question.";
    valid.push(...answers);
  }
  if (valid.length !== picked.size) return "Please answer every question.";

  const counted = await getDb().$transaction(async (tx) => {
    // Matches only once per person, even if the form is sent twice at the same moment.
    const { count } = await tx.participant.updateMany({
      where: { id: participant.id, hasVoted: false, poll: { status: "RUNNING", endsAt: { gt: new Date() } } },
      data: { hasVoted: true },
    });
    if (count === 0) return false;
    for (const id of valid.sort((a, b) => a - b)) await tx.option.update({ where: { id }, data: { votes: { increment: 1 } } });
    if (!poll.anonymous)
      await tx.openVote.createMany({ data: valid.map((optionId) => ({ optionId, participantId: participant.id })) });
    return true;
  });
  if (!counted) return "Your vote could not be counted. Please reload the page.";
  revalidatePath(`/vote/${token}`);
  return null;
}
