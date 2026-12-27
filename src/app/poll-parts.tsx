import { isOver, longDate, type FullPoll, type Results } from "@/lib/polls";

export function PollSign({ poll }: { poll: FullPoll }) {
  const end = poll.endsAt && longDate(poll.endsAt);
  return (
    <div className={poll.status === "CANCELLED" ? "sign red" : "sign"}>
      <h1>{poll.title}</h1>
      {poll.status === "CANCELLED" ? <p>This poll was cancelled.</p> : end && <p>{isOver(poll) ? `Ended on ${end}` : `Open until ${end}`}</p>}
    </div>
  );
}

export function PollText({ poll, documentBase }: { poll: FullPoll; documentBase: string }) {
  return (
    <>
      {poll.intro.split(/\n{2,}/).map((part, index) => <p key={index} className="text">{part}</p>)}
      {poll.documents.length > 0 && (
        <>
          <h3>Documents to read</h3>
          <ul className="papers">
            {poll.documents.map((d) => (
              <li key={d.id}>
                <a href={`${documentBase}/${d.id}`} target="_blank">
                  <svg viewBox="0 0 26 32" aria-hidden="true" fill="none" stroke="#0b55a5" strokeWidth="2.2" strokeLinejoin="round">
                    <path d="M2 2h14l8 8v20H2zM16 2v8h8M7 17h12M7 23h12" />
                  </svg>
                  {d.title} (PDF)
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export function ResultList({ results }: { results: Results }) {
  return (
    <section className="card">
      <h2>{results.over ? "Final result" : "Interim result"}</h2>
      <p className="muted">{results.voted} of {results.eligible} people voted.</p>
      {results.questions.map((question, index) => (
        <div key={question.id} className="result">
          <h3>{results.questions.length > 1 && `${index + 1}. `}{question.text}</h3>
          {question.options.map((option) => {
            const percent = results.voted ? Math.round((option.votes / results.voted) * 100) : 0;
            return (
              <div key={option.id} className="answer">
                <span>{option.text}</span>
                <span>{option.votes} ({percent} %)</span>
                <div className="track"><div style={{ width: `${percent}%` }} /></div>
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}

export function QuestionPreview({ poll }: { poll: FullPoll }) {
  return poll.questions.map((question, index) => (
    <fieldset key={question.id} className="question">
      <legend>{poll.questions.length > 1 && `${index + 1}. `}{question.text}</legend>
      {question.multiple && <p className="hint">You can choose more than one answer.</p>}
      {question.options.map((option) => (
        <label key={option.id} className="option">
          <input type={question.multiple ? "checkbox" : "radio"} name={`q${question.id}`} />
          {option.text}
        </label>
      ))}
    </fieldset>
  ));
}
