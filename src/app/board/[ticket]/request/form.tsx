"use client";

import { useState, useTransition } from "react";
import { Done } from "@/app/signs";
import { TargetGroup } from "@/app/target-group";
import type { AudienceKey } from "@/lib/groups";
import { sendPollRequest } from "@/app/board/actions";

type Question = { text: string; answers: string; multiple: boolean };
const EMPTY: Question = { text: "", answers: "Yes\nNo\nAbstain", multiple: false };
const MB = 1024 * 1024;
const MAX = 5;

export function RequestForm({ ticket, sender, countries, firstDay }: { ticket: string; sender: { email: string; office: string }; countries: { id: string; name: string }[]; firstDay: string }) {
  const [group, setGroup] = useState<{ audience: AudienceKey | ""; offices: string[]; countries: string[] }>({ audience: "", offices: [], countries: [] });
  const [questions, setQuestions] = useState([EMPTY]);
  const [files, setFiles] = useState<File[]>([]);
  const [none, setNone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  const edit = (index: number, part: Partial<Question>) => setQuestions(questions.map((q, i) => (i === index ? { ...q, ...part } : q)));

  if (sent)
    return (
      <Done title="Thank you, your request has been sent">
        <p>You will receive a copy by email. The webmaster sets up the poll and shows it to you before it goes out.</p>
      </Done>
    );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        if (group.audience === "OFFICES" && group.offices.length === 0) return setError("Please choose at least one office.");
        const short = questions.findIndex((q) => q.answers.split("\n").filter((line) => line.trim()).length < 2);
        if (short >= 0) return setError(`Question ${short + 1} needs at least two answers.`);
        if (files.length > MAX) return setError(`Please attach at most ${MAX} files.`);
        if (files.some((file) => !/\.pdf$/i.test(file.name))) return setError("Only PDF files are allowed.");
        if (files.reduce((sum, file) => sum + file.size, 0) > 20 * MB) return setError("The files are larger than 20 MB together.");
        const body = new FormData();
        body.set("draft", JSON.stringify({ title: data.get("title"), intro: data.get("intro"), endDay: data.get("endDay"), ...group, questions }));
        files.forEach((file) => body.append("files", file));
        start(async () => {
          const problem = await sendPollRequest(ticket, body).catch(() => "That did not work. Please check your connection and try again.");
          setError(problem);
          if (problem) return;
          setSent(true);
          window.scrollTo(0, 0);
        });
      }}
    >
      <fieldset disabled={pending}>
        <section className="card">
          <h1>Request a poll</h1>
          <p>
            Fill in this form and the webmaster sets up the poll for you. You see it before it goes out. Polls outside the
            European Board also need the approval of the Chairman. All polls are anonymous and not binding.
          </p>
          <p className="hint">Please fill in every field.</p>
          <p className="note">You are requesting this poll as <strong>{sender.office}</strong> ({sender.email}).</p>
          <label>
            Title
            <span className="hint">The voters see it in the subject of the email.</span>
            <input name="title" maxLength={200} required />
          </label>
          <label>
            What is it about?
            <span className="hint">Background, why you are asking, and what happens with the result. The voters read this text as you write it.</span>
            <textarea name="intro" rows={8} minLength={40} maxLength={20000} required />
          </label>
          <TargetGroup value={group} change={(part) => setGroup({ ...group, ...part })} allCountries={countries} />
          <label>
            Last day to vote
            <span className="hint">At least one week from today, better two. The poll ends at 23:59 Berlin time.</span>
            <input type="date" name="endDay" className="short" min={firstDay} required />
          </label>
        </section>

        {questions.map((question, index) => (
          <section className="card" key={index}>
            <div className="row">
              <h2>{questions.length > 1 ? `Question ${index + 1}` : "Your question"}</h2>
              {questions.length > 1 && (
                <button type="button" className="quiet" onClick={() => setQuestions(questions.filter((_, i) => i !== index))}>Remove</button>
              )}
            </div>
            <label>
              Question
              <textarea rows={2} maxLength={1000} required value={question.text} onChange={(e) => edit(index, { text: e.target.value })} />
            </label>
            <label>
              Answers
              <span className="hint">One answer per line, at least two</span>
              <textarea rows={4} required value={question.answers} onChange={(e) => edit(index, { answers: e.target.value })} />
            </label>
            <label className="check">
              <input type="checkbox" checked={question.multiple} onChange={(e) => edit(index, { multiple: e.target.checked })} />
              More than one answer allowed
            </label>
          </section>
        ))}
        {questions.length < 10 && (
          <p><button type="button" className="quiet" onClick={() => setQuestions([...questions, EMPTY])}>Add another question</button></p>
        )}

        <section className="card">
          <h2>Documents for the voters</h2>
          <label>
            Attach PDF files
            <span className="hint">For example a draft or a proposal the voters should read first. Up to {MAX} files, 20 MB together.</span>
            <input
              type="file"
              accept="application/pdf,.pdf"
              multiple
              onChange={(event) => {
                const chosen = [...(event.target.files ?? [])];
                event.target.value = "";
                if (chosen.length === 0) return;
                setFiles([...files, ...chosen]);
                setNone(false);
              }}
            />
          </label>
          {files.length > 0 && (
            <ul className="files">
              {files.map((file, index) => (
                <li key={index}>
                  <span>✓ {file.name}</span>
                  <button type="button" className="quiet" onClick={() => setFiles(files.filter((_, i) => i !== index))}>Remove</button>
                </li>
              ))}
            </ul>
          )}
          {files.length === 0 && (
            <label className="check"><input type="checkbox" name="none" required checked={none} onChange={(e) => setNone(e.target.checked)} />No documents needed</label>
          )}
        </section>
        <label className="check"><input type="checkbox" required />I have checked the text. It is neutral and can go out like this.</label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="big">{pending ? "Sending …" : "Send request"}</button>
      </fieldset>
    </form>
  );
}
