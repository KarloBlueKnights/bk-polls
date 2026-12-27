import { PollSign, PollText, QuestionPreview } from "@/app/poll-parts";
import { getRecipients } from "@/lib/compass";
import { sha256 } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { describeGroup, SMALL_GROUP } from "@/lib/groups";
import { getPoll } from "@/lib/polls";
import { privacyText } from "@/lib/texts";
import { ApprovalForm } from "./form";

export default async function ApprovePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await getDb().poll.findFirst({ where: { approvalTokenHash: sha256(token), status: "PENDING_APPROVAL" }, select: { id: true } });
  const poll = found && (await getPoll(found.id));
  if (!poll)
    return (
      <section className="card narrow">
        <h1>Nothing to approve</h1>
        <p>This link is no longer valid. The poll was already approved, sent back or withdrawn.</p>
      </section>
    );
  const recipients = await getRecipients(poll).catch(() => null);
  const note = (
    <section className="note">
      <strong>This poll is waiting for your approval</strong>
      <dl className="facts">
        {poll.requestedBy && <><dt>Requested by</dt><dd>{poll.requestedBy}</dd></>}
        <dt>Target group</dt>
        <dd>{describeGroup(poll)}</dd>
        {recipients && <><dt>Recipients today</dt><dd>{recipients.people.length}</dd></>}
      </dl>
      {recipients && poll.anonymous && recipients.people.length < SMALL_GROUP && (
        <p><strong>Small group:</strong> with so few people, others may guess who voted how, even though the poll is anonymous.</p>
      )}
    </section>
  );
  return (
    <ApprovalForm token={token} count={recipients?.people.length ?? null} note={note}>
      <PollSign poll={poll} />
      <section className="card">
        <PollText poll={poll} documentBase={`/approve/${token}/documents`} />
        <QuestionPreview poll={poll} />
        <p className="hint">{privacyText(poll.anonymous)}</p>
      </section>
    </ApprovalForm>
  );
}
