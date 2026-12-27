import { recordResponse } from "@/lib/archive";
import { findMember, getFinishedPoll } from "@/lib/board";

export async function GET(_: Request, { params }: { params: Promise<{ ticket: string; id: string }> }) {
  const { ticket, id } = await params;
  if (!(await findMember(ticket))) return new Response("This link has expired.", { status: 404 });
  return recordResponse(await getFinishedPoll(id));
}
