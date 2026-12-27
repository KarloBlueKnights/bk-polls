import Link from "next/link";
import { requireMember } from "@/lib/board";
import { getDb } from "@/lib/db";
import { describeGroup } from "@/lib/groups";
import { isOver, longDate, STATUS } from "@/lib/polls";

export default async function ResultsPage({ params }: { params: Promise<{ ticket: string }> }) {
  const { ticket } = await params;
  await requireMember(ticket);
  const polls = await getDb().poll.findMany({ where: { status: { in: ["RUNNING", "CLOSED", "CANCELLED"] } }, orderBy: { id: "desc" } });
  return (
    <>
      <p><Link href={`/board/${ticket}`}>← European Board</Link></p>
      <h1>Poll results</h1>
      <p className="muted">The result of a poll appears here when it has ended.</p>
      {polls.length === 0 && <p>There are no polls yet.</p>}
      <ul className="list">
        {polls.map((poll) => {
          const status = isOver(poll) ? "CLOSED" : poll.status;
          return (
            <li key={poll.id}>
              <div>
                {status === "RUNNING" ? <strong>{poll.title}</strong> : <Link href={`/board/${ticket}/results/${poll.id}`}>{poll.title}</Link>}
                <span className="hint">
                  {describeGroup(poll)}
                  {poll.endsAt && status !== "CANCELLED" && `, ${status === "RUNNING" ? "open until" : "ended on"} ${longDate(poll.endsAt)}`}
                </span>
              </div>
              <span className={`plate ${status}`}>{STATUS[status]}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
