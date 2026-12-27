import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { UPLOAD_DIR } from "@/lib/polls";

export async function pdfResponse(document: { title: string; storedName: string } | null) {
  if (!document) return new Response("Not found", { status: 404 });
  const bytes = await readFile(join(UPLOAD_DIR, document.storedName));
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(document.title).replace(/['()*]/g, "_")}.pdf`,
      "Cache-Control": "private, no-store",
    },
  });
}
