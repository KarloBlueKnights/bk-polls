"use client";

import { useState, useTransition } from "react";
import { castVote } from "../actions";

type Question = { id: number; text: string; multiple: boolean; options: { id: number; text: string }[] };

export function VoteForm({ token, questions }: { token: string; questions: Question[] }) {
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const open = questions.findIndex((q) => !data.has(`q${q.id}`));
        if (open >= 0) return setError(`Please answer question ${open + 1}.`);
        const chosen = questions.flatMap((q) => data.getAll(`q${q.id}`).map(Number));
        start(async () =>
          setError(await castVote(token, chosen).catch(() => "Something went wrong. Please reload the page and try again.")),
        );
      }}
    >
      {questions.map((question, index) => (
        <fieldset key={question.id} className="question">
          <legend>{questions.length > 1 && `${index + 1}. `}{question.text}</legend>
          {question.multiple && <p className="hint">You can choose more than one answer.</p>}
          {question.options.map((option) => (
            <label key={option.id} className="option">
              <input type={question.multiple ? "checkbox" : "radio"} name={`q${question.id}`} value={option.id} />
              {option.text}
            </label>
          ))}
        </fieldset>
      ))}
      {error && <p className="error" role="alert">{error}</p>}
      <button className="big" disabled={pending}>{pending ? "Sending …" : "Submit vote"}</button>
      <p className="hint" style={{ marginTop: 14 }}>You can vote once. Your vote cannot be changed afterwards.</p>
    </form>
  );
}
