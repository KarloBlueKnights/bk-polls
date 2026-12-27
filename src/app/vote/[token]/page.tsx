import { PollSign, PollText, ResultList } from "@/app/poll-parts";
import { Done, PaperLink } from "@/app/signs";
import { getPoll, getResults, longDate } from "@/lib/polls";
import { privacyText } from "@/lib/texts";
import { findParticipant } from "@/lib/vote";
import { VoteForm } from "./form";

export default async function VotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const participant = await findParticipant(token);
  const poll = participant && (await getPoll(participant.pollId));
  if (!participant || !poll)
    return (
      <section className="card narrow">
        <div className="sign red"><h1>This link is not valid</h1></div>
        <p>Please open the complete link from your invitation email.</p>
      </section>
    );

  const text = (
    <section className="card">
      <PollText poll={poll} documentBase={`/vote/${token}/documents`} />
    </section>
  );
  if (poll.status === "CANCELLED")
    return (
      <>
        <PollSign poll={poll} />
        {poll.cancelReason && <section className="card"><h2>Why it was cancelled</h2><p className="text">{poll.cancelReason}</p></section>}
        {text}
      </>
    );

  const results = await getResults(poll);
  const canVote = !results.over && !participant.hasVoted;
  return (
    <>
      {participant.hasVoted && (
        <Done title="Thank you, your vote has been counted">
          {!results.visible && poll.endsAt && (
            <p>
              The result will appear here {poll.audience === "BOARD" ? "" : `after ${poll.interimMin} votes or `}
              when the poll ends on {longDate(poll.endsAt)}. Please keep your link.
            </p>
          )}
        </Done>
      )}
      <PollSign poll={poll} />
      {!canVote && results.visible && <ResultList results={results} />}
      {poll.protocolSha256 && (
        <ul className="papers"><li><PaperLink href={`/vote/${token}/record`} text="Record of this poll (PDF)" /></li></ul>
      )}
      {text}
      {canVote && (
        <section className="card">
          <VoteForm
            token={token}
            questions={poll.questions.map(({ id, text, multiple, options }) => ({
              id, text, multiple, options: options.map((o) => ({ id: o.id, text: o.text })),
            }))}
          />
          <p className="hint">{privacyText(poll.anonymous)}</p>
        </section>
      )}
    </>
  );
}
