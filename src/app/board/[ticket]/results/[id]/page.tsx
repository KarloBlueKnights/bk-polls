import Link from "next/link";
import { notFound } from "next/navigation";
import { PollSign, ResultList } from "@/app/poll-parts";
import { PaperLink } from "@/app/signs";
import { getFinishedPoll, requireMember } from "@/lib/board";
import { describeGroup } from "@/lib/groups";
import { getResults } from "@/lib/polls";

export default async function ResultPage({ params }: { params: Promise<{ ticket: string; id: string }> }) {
  const { ticket, id } = await params;
  await requireMember(ticket);
  const poll = await getFinishedPoll(id);
  if (!poll) notFound();
  const results = await getResults(poll);
  return (
    <>
      <p><Link href={`/board/${ticket}/results`}>← All results</Link></p>
      <PollSign poll={poll} />
      <p className="muted">Target group: {describeGroup(poll)}</p>
      {results.visible && <ResultList results={results} />}
      {poll.cancelReason && <section className="card"><h2>Why it was cancelled</h2><p className="text">{poll.cancelReason}</p></section>}
      <section className="card">
        <h2>What it was about</h2>
        {poll.intro.split(/\n{2,}/).map((part, index) => <p key={index} className="text">{part}</p>)}
      </section>
      <section className="card">
        {poll.protocolSha256
          ? <ul className="papers"><li><PaperLink href={`/board/${ticket}/results/${poll.id}/record`} text="Record of this poll (PDF)" /></li></ul>
          : <p>The record is being created. It appears here in about two minutes.</p>}
      </section>
    </>
  );
}
