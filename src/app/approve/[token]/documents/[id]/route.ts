import { sha256 } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { pdfResponse } from "@/lib/documents";

export async function GET(_: Request, { params }: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await params;
  if (!/^\d{1,9}$/.test(id)) return pdfResponse(null);
  return pdfResponse(
    await getDb().document.findFirst({ where: { id: Number(id), poll: { approvalTokenHash: sha256(token), status: "PENDING_APPROVAL" } } }),
  );
}
