import { currentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { pdfResponse } from "@/lib/documents";

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return new Response("Please log in.", { status: 401 });
  const { id } = await params;
  return pdfResponse(/^\d{1,9}$/.test(id) ? await getDb().document.findUnique({ where: { id: Number(id) } }) : null);
}
