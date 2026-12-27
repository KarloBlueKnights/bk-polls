"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Done } from "@/app/signs";
import { approve, sendBack } from "../actions";

export function ApprovalForm({ token, count, note, children }: { token: string; count: number | null; note: ReactNode; children: ReactNode }) {
  const [comment, setComment] = useState("");
  const [answer, setAnswer] = useState<{ error?: string; done?: string }>({});
  const [pending, start] = useTransition();
  const failed = () => ({ error: "Something went wrong. Please reload the page." });
  if (answer.done) return <><Done title={answer.done} />{children}</>;
  if (count === null)
    return <>{note}<p className="error">The member database cannot be reached at the moment. Please try again later.</p>{children}</>;
  return (
    <>
      {note}
      {children}
      <section className="card">
      <h2>Your approval</h2>
      <p>If you approve, {count} people get an invitation at once. After that the poll can no longer be changed.</p>
      <button type="button" className="big" disabled={pending} onClick={() => start(async () => setAnswer(await approve(token).catch(failed)))}>
        {pending ? "Working …" : `Approve and send ${count} invitations`}
      </button>
      <label>
        Or send it back: what should be changed?
        <textarea rows={3} maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} />
      </label>
      <button type="button" className="quiet" disabled={pending} onClick={() => start(async () => setAnswer(await sendBack(token, comment).catch(failed)))}>
        Send back for changes
      </button>
      {answer.error && <p className="error" role="alert">{answer.error}</p>}
      </section>
    </>
  );
}
