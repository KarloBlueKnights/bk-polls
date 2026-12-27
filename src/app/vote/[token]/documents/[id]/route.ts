import { getDb } from "@/lib/db";
import { pdfResponse } from "@/lib/documents";
import { findParticipant } from "@/lib/vote";

export async function GET(_: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  const participant = await findParticipant(token);
  if (!participant || !/^\d{1,9}$/.test(id)) return pdfResponse(null);
  return pdfResponse(await getDb().document.findFirst({ where: { id: Number(id), pollId: participant.pollId } }));
}
