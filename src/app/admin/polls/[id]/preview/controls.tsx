"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cancelPoll, sendMails, startTestPoll, submitPoll, withdrawPoll } from "@/app/admin/actions";

export function StartTest({ id, mail }: { id: number; mail: boolean }) {
  const router = useRouter();
  const [emails, setEmails] = useState("");
  const [withMail, setWithMail] = useState(mail);
  const [error, setError] = useState("");
  const [links, setLinks] = useState<{ email: string; url: string }[]>([]);
  const [pending, start] = useTransition();
  if (links.length > 0)
    return (
      <section className="card">
        <h2>The poll is running</h2>
        <p>{withMail ? "The invitations are being sent. " : ""}These links are shown only once, on the test system only.</p>
        <ul className="list">
          {links.map((link) => <li key={link.email}>{link.email}<a href={link.url} target="_blank">{link.url}</a></li>)}
        </ul>
        <button type="button" onClick={() => router.refresh()}>Done</button>
      </section>
    );
  return (
    <section className="card">
      <h2>Start with test voters (test system only)</h2>
      <p>You get one personal link for each address. After the start the poll can no longer be changed.</p>
      <label>
        Test voters
        <span className="hint">One email address per line</span>
        <textarea rows={4} value={emails} onChange={(e) => setEmails(e.target.value)} />
      </label>
      <label className="check">
        <input type="checkbox" checked={withMail} disabled={!mail} onChange={(e) => setWithMail(e.target.checked)} />
        Send the invitations by email{!mail && " (mail is not set up yet)"}
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => {
          const answer = await startTestPoll(id, emails, withMail);
          setError(answer.error ?? "");
          setLinks(answer.links ?? []);
        })}
      >
        {pending ? "Starting …" : "Start test poll"}
      </button>
    </section>
  );
}

export function CancelPoll({ id }: { id: number }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  if (!open) return <p><button type="button" className="quiet" onClick={() => setOpen(true)}>Cancel this poll</button></p>;
  return (
    <section className="card">
      <h2>Cancel this poll</h2>
      <p>Voting stops at once and there will be no result. This cannot be undone.</p>
      <label>
        Reason, shown to all voters
        <textarea rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button
        type="button"
        className="danger"
        disabled={pending}
        onClick={() => start(async () => setError((await cancelPoll(id, reason)) ?? ""))}
      >
        Yes, cancel the poll
      </button>{" "}
      <button type="button" className="quiet" onClick={() => setOpen(false)}>No, keep it running</button>
    </section>
  );
}

type MailState = { invited: number; total: number; open: number; toRemind: number; sending: boolean; errorCount: number; errors: { email: string; text: string }[] };

export function MailStatus({ id, state }: { id: number; state: MailState }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const busy = pending || state.sending;
  const send = (reminder: boolean) =>
    start(async () => {
      await sendMails(id, reminder);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      router.refresh();
    });
  return (
    <section className="card">
      <h2>Emails</h2>
      <p>
        {state.invited} of {state.total} invitations sent.
        {state.sending && " Sending is in progress."}
      </p>
      {state.errors.length > 0 && (
        <>
          <p className="error">{state.errorCount} emails could not be sent{state.errorCount > state.errors.length && `, the first ${state.errors.length} are`}:</p>
          <ul>{state.errors.map((item) => <li key={item.email}>{item.email}: {item.text}</li>)}</ul>
        </>
      )}
      <div className="buttons">
        {state.open > 0 && <button type="button" disabled={busy} onClick={() => send(false)}>Send {state.open} open invitations</button>}
        {state.toRemind > 0 && (
          <button type="button" className="quiet" disabled={busy} onClick={() => send(true)}>Remind {state.toRemind} who have not voted</button>
        )}
        <button type="button" className="quiet" onClick={() => router.refresh()}>Refresh</button>
      </div>
      <p className="hint">Nobody is reminded more than once in 24 hours.</p>
    </section>
  );
}

export function Submit({ id, board, count }: { id: number; board: boolean; count: number }) {
  const [sure, setSure] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const run = () => start(async () => setError((await submitPoll(id)) ?? ""));
  return (
    <section className="card">
      <h2>{board ? "Start this poll" : "Ask for approval"}</h2>
      <p>
        {board
          ? `${count} Board members get an invitation with a personal link. After the start the poll can no longer be changed.`
          : `The Chairman gets an email with a link to approve this poll. After that ${count} people get an invitation with a personal link.`}
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {!board ? (
        <button type="button" disabled={pending} onClick={run}>{pending ? "Sending …" : "Submit for approval"}</button>
      ) : sure ? (
        <>
          <button type="button" disabled={pending} onClick={run}>{pending ? "Starting …" : `Yes, send ${count} invitations now`}</button>{" "}
          <button type="button" className="quiet" disabled={pending} onClick={() => setSure(false)}>No, not yet</button>
        </>
      ) : (
        <button type="button" onClick={() => setSure(true)}>Start and send invitations</button>
      )}
    </section>
  );
}

export function Withdraw({ id, approver }: { id: number; approver: string }) {
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <section className="card">
      <h2>Waiting for approval</h2>
      <p>The approval link was sent to {approver}. No voter has been invited yet. If you take the poll back, the link stops working.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="button" className="quiet" disabled={pending} onClick={() => start(async () => setError((await withdrawPoll(id)) ?? ""))}>
        Take back and edit
      </button>
    </section>
  );
}
