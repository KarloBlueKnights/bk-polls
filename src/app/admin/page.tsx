import Link from "next/link";
import { logout } from "@/app/login/actions";
import { requireAdmin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { describeGroup } from "@/lib/groups";
import { isOver, STATUS } from "@/lib/polls";
import { boardUrl } from "@/lib/board";
import { createPoll } from "./actions";

export default async function AdminPage() {
  const user = await requireAdmin();
  const polls = await getDb().poll.findMany({ orderBy: { id: "desc" } });
  return (
    <>
      <div className="row">
        <h1>Polls</h1>
        <form action={logout} className="row">
          <span className="muted">{user.name}</span>
          <button className="quiet">Log out</button>
        </form>
      </div>
      <form action={createPoll} className="card">
        <label>
          Title of a new poll
          <input name="title" maxLength={200} required />
        </label>
        <button>Create draft</button>
      </form>
      {polls.length === 0 && <p className="muted">No polls yet. Enter a title above to create the first one.</p>}
      <ul className="list">
        {polls.map((poll) => {
          const status = isOver(poll) ? "CLOSED" : poll.status;
          return (
            <li key={poll.id}>
              <div>
                <Link href={poll.status === "DRAFT" ? `/admin/polls/${poll.id}` : `/admin/polls/${poll.id}/preview`}>{poll.title}</Link>
                <span className="hint">{describeGroup(poll)}{poll.requestedBy && `, requested by ${poll.requestedBy}`}</span>
              </div>
              <span className={`plate ${status}`}>{STATUS[status]}</span>
            </li>
          );
        })}
      </ul>
      <section className="card">
        <h2>Page for Board members</h2>
        <p>This address never changes. The members of the European Board enter their email address there and get a temporary link to request a poll or see the results. Each request arrives here as a draft, and you get an email.</p>
        <p className="link">{boardUrl()}</p>
      </section>
    </>
  );
}
