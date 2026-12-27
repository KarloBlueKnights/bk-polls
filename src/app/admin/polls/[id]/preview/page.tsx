import Link from "next/link";
import { notFound } from "next/navigation";
import { PollSign, PollText, QuestionPreview, ResultList } from "@/app/poll-parts";
import { PaperLink } from "@/app/signs";
import { endTestPoll } from "@/app/admin/actions";
import { requireAdmin } from "@/lib/auth";
import { getRecipients } from "@/lib/compass";
import { describeGroup, SMALL_GROUP } from "@/lib/groups";
import { getPoll, getResults, longDate, missingParts, STATUS } from "@/lib/polls";
import { getDb } from "@/lib/db";
import { isSending, isTest, mailReady } from "@/lib/mail";
import { privacyText } from "@/lib/texts";
import { CancelPoll, MailStatus, StartTest, Submit, Withdraw } from "./controls";

export default async function PreviewPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const poll = await getPoll(Number((await params).id));
  if (!poll) notFound();
  const draft = poll.status === "DRAFT";
  const editable = draft;
  const missing = editable ? missingParts(poll) : [];
  const results = await getResults(poll);
  const running = poll.status === "RUNNING" && !results.over;
  const people = running && mailReady()
    ? await getDb().participant.findMany({ where: { pollId: poll.id }, select: { email: true, invitedAt: true, remindedAt: true, hasVoted: true, mailError: true } })
    : null;
  const waiting = poll.status === "PENDING_APPROVAL";
  const groupReady = poll.audience !== "OFFICES" || poll.offices.length > 0;
  const recipients = (draft || waiting) && groupReady ? await getRecipients(poll).catch(() => null) : undefined;
  const dayAgo = Date.now() - 86_400_000;
  return (
    <>
      <p><Link href={editable ? `/admin/polls/${poll.id}` : "/admin"}>← {editable ? "Back to editing" : "All polls"}</Link></p>
      <section className="note">
        <strong>{draft ? "Preview of your draft" : waiting ? "Waiting for the Chairman" : results.over ? "Closed" : STATUS[poll.status]}</strong>
        <dl className="facts">
          {poll.requestedBy && <><dt>Requested by</dt><dd>{poll.requestedBy}</dd></>}
          <dt>Target group</dt>
          <dd>{describeGroup(poll)}</dd>
          {recipients && (
            <>
              <dt>Recipients today</dt>
              <dd>{recipients.people.length}{recipients.unreachable > 0 && ` (${recipients.unreachable} more cannot be reached by email)`}</dd>
            </>
          )}
          {!draft && !waiting && <><dt>Voted so far</dt><dd>{results.voted} of {results.eligible}</dd></>}
          {draft && <><dt>Documents</dt><dd>{poll.documents.length || "none"}</dd></>}
          {poll.approvedAt && <><dt>Approved</dt><dd>{poll.approvedByEmail}, {longDate(poll.approvedAt)}</dd></>}
        </dl>
        {recipients === null && <p className="error">The member database cannot be reached at the moment.</p>}
        {recipients && poll.anonymous && recipients.people.length > 0 && recipients.people.length < SMALL_GROUP && (
          <p><strong>Small group:</strong> with so few people, others may guess who voted how, even though the poll is anonymous.</p>
        )}
        {poll.status === "RUNNING" && !results.visible && <p>The result stays hidden, for administrators too, until the poll ends.</p>}
        {poll.cancelReason && <p className="text">Reason: {poll.cancelReason}</p>}
        {missing.length > 0 && (
          <>
            <p>Still missing before this poll can be sent:</p>
            <ul>{missing.map((text) => <li key={text}>{text}</li>)}</ul>
          </>
        )}
      </section>
      <PollSign poll={poll} />
      {results.visible && <ResultList results={results} />}
      {people && (
        <MailStatus
          id={poll.id}
          state={{
            total: people.length,
            invited: people.filter((p) => p.invitedAt).length,
            open: people.filter((p) => !p.invitedAt && !p.hasVoted).length,
            toRemind: people.filter((p) => p.invitedAt && !p.hasVoted && (!p.remindedAt || p.remindedAt.getTime() < dayAgo)).length,
            sending: isSending(poll.id),
            errorCount: people.filter((p) => p.mailError).length,
            errors: people.flatMap((p) => (p.mailError ? [{ email: p.email, text: p.mailError }] : [])).slice(0, 25),
          }}
        />
      )}
      {(results.over || poll.status === "CANCELLED") && (
        <section className="card">
          <h2>Archive</h2>
          {poll.protocolSha256 ? (
            <>
              <ul className="papers"><li><PaperLink href={`/admin/polls/${poll.id}/record`} text="Record of this poll (PDF)" /></li></ul>
              <p className="hint" style={{ overflowWrap: "anywhere" }}>SHA-256 checksum: {poll.protocolSha256}</p>
            </>
          ) : (
            <p>The record is created automatically. It appears here about two minutes after the end.</p>
          )}
        </section>
      )}
      <section className="card">
        <PollText poll={poll} documentBase="/admin/documents" />
        {!results.over && <QuestionPreview poll={poll} />}
        <p className="hint">{privacyText(poll.anonymous)}</p>
      </section>
      {editable && missing.length === 0 && recipients && recipients.people.length > 0 && (
        <Submit id={poll.id} board={poll.audience === "BOARD"} count={recipients.people.length} />
      )}
      {waiting && <Withdraw id={poll.id} approver={poll.approvedByEmail ?? ""} />}
      {editable && missing.length === 0 && isTest() && <StartTest id={poll.id} mail={mailReady()} />}
      {poll.status === "RUNNING" && !results.over && isTest() && (
        <form action={endTestPoll.bind(null, poll.id)}><button className="quiet">End now (test system only)</button></form>
      )}
      {poll.status === "RUNNING" && !results.over && <CancelPoll id={poll.id} />}
    </>
  );
}
