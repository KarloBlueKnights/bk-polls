import { sha256 } from "@/lib/crypto";
import { getDb } from "@/lib/db";

export function findParticipant(token: string) {
  if (!/^[\w-]{43}$/.test(token)) return Promise.resolve(null);
  return getDb().participant.findUnique({
    where: { tokenHash: sha256(token) },
    select: { id: true, pollId: true, hasVoted: true },
  });
}
