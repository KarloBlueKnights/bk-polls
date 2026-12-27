import { recordResponse } from "@/lib/archive";
import { currentUser } from "@/lib/auth";
import { getPoll } from "@/lib/polls";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response("Please log in.", { status: 401 });
  return recordResponse(await getPoll(Number((await params).id)));
}
