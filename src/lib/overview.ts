import { getDb } from "@/lib/db";
import { mailReady, mayReceive, sendOverview, type OverviewLine } from "@/lib/mail";

const store = globalThis as unknown as { pollsOverviewDay?: string };
const berlin = (options: Intl.DateTimeFormatOptions) => new Date().toLocaleString("sv-SE", { timeZone: "Europe/Berlin", ...options });

// Tells the administrators how many people voted: once in the evening, and at once when everybody has voted.
// There is deliberately no mail for a single vote, because its time could show who has just voted.
export async function reportVotes(): Promise<void> {
  if (!mailReady()) return;
  const db = getDb();
  const polls = await db.poll.findMany({ where: { status: "RUNNING", endsAt: { gt: new Date() } }, orderBy: { id: "asc" } });
  const lines: (OverviewLine & { id: number; reported: number })[] = [];
  for (const { id, title, endsAt, reportedVotes } of polls) {
    if (!endsAt) continue;
    const eligible = await db.participant.count({ where: { pollId: id } });
    const voted = await db.participant.count({ where: { pollId: id, hasVoted: true } });
    lines.push({ id, title, endsAt, eligible, voted, reported: reportedVotes });
  }

  for (const line of lines) {
    if (line.eligible === 0 || line.voted < line.eligible || line.reported >= line.voted) continue;
    if (await send([line], true)) {
      await db.poll.update({ where: { id: line.id }, data: { reportedVotes: line.voted } });
      line.reported = line.voted;
    }
  }

  const today = berlin({ dateStyle: "short" });
  if (Number(berlin({ hour: "2-digit" })) !== Number(process.env.OVERVIEW_HOUR ?? 18) || store.pollsOverviewDay === today) return;
  store.pollsOverviewDay = today;
  const last = await db.auditLog.findFirst({ where: { action: "OVERVIEW_SENT" }, orderBy: { id: "desc" } });
  if (last && last.at.toLocaleString("sv-SE", { timeZone: "Europe/Berlin", dateStyle: "short" }) === today) return;
  if (!lines.some((line) => line.voted > line.reported)) return;
  if (!(await send(lines, false))) return;
  for (const line of lines) await db.poll.update({ where: { id: line.id }, data: { reportedVotes: line.voted } });
  await db.auditLog.create({ data: { actor: "system", action: "OVERVIEW_SENT" } });
}

async function send(lines: OverviewLine[], everybody: boolean): Promise<boolean> {
  const admins = await getDb().user.findMany({ where: { active: true }, select: { email: true } });
  let sent = false;
  for (const { email } of admins) {
    if (!mayReceive(email)) continue;
    try {
      await sendOverview(email, lines, everybody);
      sent = true;
    } catch (error) {
      console.error("Overview mail:", error instanceof Error ? error.message : error);
    }
  }
  return sent;
}
