import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { getApprover } from "@/lib/compass";
import { getDb } from "@/lib/db";
import { mailReady, mayReceive, recordName, sendRecord } from "@/lib/mail";
import { reportVotes } from "@/lib/overview";
import { getPoll, UPLOAD_DIR } from "@/lib/polls";
import { buildRecord } from "@/lib/record-pdf";

const DIR = join(UPLOAD_DIR, "records");
const fileOf = (id: number) => join(DIR, `poll-${id}.pdf`);
const hashOf = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
const store = globalThis as unknown as { pollsArchive?: NodeJS.Timeout; pollsArchiveBusy?: boolean };

// Once a minute: close polls that have ended, write the record of every finished poll and report the number of votes.
export function startArchive() {
  if (store.pollsArchive) return;
  const run = () => archive().catch((error) => console.error("Archive:", error instanceof Error ? error.message : error));
  store.pollsArchive = setInterval(run, 60_000);
  store.pollsArchive.unref();
}

async function archive() {
  if (store.pollsArchiveBusy) return;
  store.pollsArchiveBusy = true;
  try {
    const db = getDb();
    // One minute of distance, so that a vote sent in the last second is certainly stored.
    const ended = await db.poll.findMany({ where: { status: "RUNNING", endsAt: { lt: new Date(Date.now() - 60_000) } }, select: { id: true, endsAt: true } });
    for (const { id, endsAt } of ended) {
      const { count } = await db.poll.updateMany({ where: { id, status: "RUNNING" }, data: { status: "CLOSED", closedAt: endsAt } });
      if (count > 0) await db.auditLog.create({ data: { actor: "system", action: "POLL_CLOSED", pollId: id } });
    }
    const open = await db.poll.findMany({ where: { status: { in: ["CLOSED", "CANCELLED"] }, protocolSha256: null }, select: { id: true }, orderBy: { id: "asc" } });
    for (const { id } of open) await writeRecord(id);
    await reportVotes();
  } finally {
    store.pollsArchiveBusy = false;
  }
}

async function writeRecord(id: number) {
  const db = getDb();
  const poll = await getPoll(id);
  if (!poll) return;
  const pdf = await buildRecord(poll);
  const sha256 = hashOf(pdf);
  await mkdir(DIR, { recursive: true, mode: 0o700 });
  await writeFile(`${fileOf(id)}.new`, pdf, { mode: 0o400 });
  await rename(`${fileOf(id)}.new`, fileOf(id));
  const { count } = await db.poll.updateMany({ where: { id, protocolSha256: null }, data: { protocolSha256: sha256 } });
  if (count === 0) return;
  await db.auditLog.create({ data: { actor: "system", action: "RECORD_CREATED", pollId: id, detail: sha256 } });

  // Copies outside this server make later changes noticeable.
  if (!mailReady()) return;
  const admins = await db.user.findMany({ where: { active: true }, select: { email: true } });
  const chairman = await getApprover().catch(() => null);
  for (const email of new Set([...admins.map((user) => user.email), ...(chairman ? [chairman] : [])])) {
    if (!mayReceive(email)) continue;
    try {
      await sendRecord(email, poll.title, id, pdf, sha256);
      await db.auditLog.create({ data: { actor: "system", action: "RECORD_SENT", pollId: id, detail: email } });
    } catch (error) {
      console.error("Record mail:", error instanceof Error ? error.message : error);
    }
  }
}

export async function recordResponse(poll: { id: number; protocolSha256: string | null } | null) {
  if (!poll?.protocolSha256) return new Response("The record of this poll does not exist yet.", { status: 404 });
  const bytes = await readFile(fileOf(poll.id)).catch(() => null);
  if (!bytes) return new Response("The record file is missing.", { status: 500 });
  if (hashOf(bytes) !== poll.protocolSha256) return new Response("Warning: the record file was changed. It no longer matches its checksum.", { status: 500 });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${recordName(poll.id)}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
