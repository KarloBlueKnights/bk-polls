"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { deletePoll, savePoll, type Draft, type Result } from "@/app/admin/actions";
import { AUDIENCES, OFFICES } from "@/lib/groups";

type Props = { id: number; initial: Draft; allCountries: { id: string; name: string }[] | null; children: ReactNode };

export function Editor({ id, initial, allCountries, children }: Props) {
  const router = useRouter();
  const [draft, setDraft] = useState(initial);
  const [dirty, setDirty] = useState(false);
  const [asking, setAsking] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function change(part: Partial<Draft>) {
    setDraft((old) => ({ ...old, ...part }));
    setDirty(true);
    setResult(null);
  }
  function changeQuestion(index: number, part: Partial<Draft["questions"][number]>) {
    change({ questions: draft.questions.map((q, i) => (i === index ? { ...q, ...part } : q)) });
  }
  const toggle = (list: string[], item: string) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  function moveUp(index: number) {
    const questions = [...draft.questions];
    [questions[index - 1], questions[index]] = [questions[index], questions[index - 1]];
    change({ questions });
  }
  function save(preview: boolean) {
    start(async () => {
      const answer = await savePoll(id, draft);
      setResult(answer);
      if (!answer.ok) return;
      setDirty(false);
      if (preview) router.push(`/admin/polls/${id}/preview`);
    });
  }

  const forced = draft.audience === "ALL_MEMBERS";
  return (
    <>
      <fieldset disabled={pending} className="plain">
        <section className="card">
          <h1>Edit poll</h1>
          <label>
            Title
            <input value={draft.title} maxLength={200} onChange={(e) => change({ title: e.target.value })} />
          </label>
          <label>
            Introduction
            <span className="hint">Explain what the poll is about and why. An empty line starts a new paragraph.</span>
            <textarea rows={12} maxLength={20000} value={draft.intro} onChange={(e) => change({ intro: e.target.value })} />
          </label>
          <label>
            Target group
            <select value={draft.audience} onChange={(e) => change({ audience: e.target.value as Draft["audience"] })}>
              {Object.entries(AUDIENCES).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          {draft.audience === "OFFICES" && (
            <fieldset className="group">
              <legend>Which offices?</legend>
              <div className="grid">
                {Object.entries(OFFICES).map(([key, name]) => (
                  <label key={key} className="check">
                    <input type="checkbox" checked={draft.offices.includes(key)} onChange={() => change({ offices: toggle(draft.offices, key) })} />
                    {name}
                  </label>
                ))}
              </div>
              {draft.offices.length === 1 && draft.offices[0] === "PRESIDENT" && (
                <p className="hint">One vote per chapter. If the president cannot be reached, the vice president or the secretary is asked.</p>
              )}
            </fieldset>
          )}
          {draft.audience !== "BOARD" && (
            <fieldset className="group">
              <legend>Which countries?</legend>
              <p className="hint">Tick nothing to ask all countries. The country of the chapter counts.</p>
              {allCountries ? (
                <div className="grid">
                  {allCountries.map(({ id: key, name }) => (
                    <label key={key} className="check">
                      <input type="checkbox" checked={draft.countries.includes(key)} onChange={() => change({ countries: toggle(draft.countries, key) })} />
                      {name}
                    </label>
                  ))}
                </div>
              ) : (
                <p className="error">The member database cannot be reached at the moment.</p>
              )}
            </fieldset>
          )}
          <label>
            Last day to vote
            <span className="hint">The poll ends at 23:59 Berlin time on this day.</span>
            <input type="date" className="short" value={draft.endDay} onChange={(e) => change({ endDay: e.target.value })} />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={forced || draft.anonymous}
              disabled={forced}
              onChange={(e) => change({ anonymous: e.target.checked })}
            />
            Anonymous poll{forced && " (always on for all members)"}
          </label>
        </section>

        {draft.questions.map((question, index) => (
          <section className="card" key={index}>
            <div className="row">
              <h2>Question {index + 1}</h2>
              <div className="buttons">
                {index > 0 && <button type="button" className="quiet" onClick={() => moveUp(index)}>Move up</button>}
                <button
                  type="button"
                  className="quiet"
                  onClick={() => change({ questions: draft.questions.filter((_, i) => i !== index) })}
                >
                  Remove
                </button>
              </div>
            </div>
            <label>
              Question
              <textarea rows={2} maxLength={1000} value={question.text} onChange={(e) => changeQuestion(index, { text: e.target.value })} />
            </label>
            <label>
              Answers
              <span className="hint">One answer per line</span>
              <textarea rows={5} value={question.answers} onChange={(e) => changeQuestion(index, { answers: e.target.value })} />
            </label>
            <label className="check">
              <input type="checkbox" checked={question.multiple} onChange={(e) => changeQuestion(index, { multiple: e.target.checked })} />
              More than one answer allowed
            </label>
          </section>
        ))}
        <p>
          <button
            type="button"
            className="quiet"
            onClick={() => change({ questions: [...draft.questions, { text: "", multiple: false, answers: "Yes\nNo\nAbstain" }] })}
          >
            Add question
          </button>
        </p>
      </fieldset>

      {children}

      <div className="bar">
        <button type="button" disabled={pending} onClick={() => save(false)}>{pending ? "Saving …" : "Save"}</button>
        <button type="button" disabled={pending} className="quiet" onClick={() => save(true)}>Save and preview</button>
        <span role="status" className={result && !result.ok ? "error" : "muted"}>
          {result?.text ?? (dirty ? "Unsaved changes" : "")}
        </span>
      </div>

      <p>
        {asking ? (
          <>
            Delete this draft and its documents for good?{" "}
            <button type="button" className="danger" disabled={pending} onClick={() => start(async () => setResult(await deletePoll(id)))}>Yes, delete</button>{" "}
            <button type="button" className="quiet" onClick={() => setAsking(false)}>No, keep it</button>
          </>
        ) : (
          <button type="button" className="quiet" onClick={() => setAsking(true)}>Delete draft</button>
        )}
      </p>
    </>
  );
}
