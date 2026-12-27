import { recordResponse } from "@/lib/archive";
import { getPoll } from "@/lib/polls";
import { findParticipant } from "@/lib/vote";

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const participant = await findParticipant((await params).token);
  return recordResponse(participant && (await getPoll(participant.pollId)));
}
