"use client";

import { useState, useTransition } from "react";
import { Done } from "@/app/signs";
import { sendBoardLink } from "./actions";

export function EmailForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, start] = useTransition();
  if (sent)
    return (
      <Done title="Please check your emails">
        <p>If {email.trim()} belongs to a member of the European Board, a link is on its way. It is valid for 24 hours. If nothing arrives, please look in your spam folder.</p>
      </Done>
    );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        start(async () => {
          const problem = await sendBoardLink(email).catch(() => "That did not work. Please try again.");
          setError(problem);
          setSent(!problem);
        });
      }}
    >
      <h1>European Board</h1>
      <p>Request a new poll or see the results of finished polls. Enter your email address, and we send you a personal link.</p>
      <label>
        Your email address
        <span className="hint">The one where you receive the polls of the European Board</span>
        <input type="email" autoComplete="email" maxLength={200} required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button disabled={pending}>{pending ? "Sending …" : "Send me the link"}</button>
    </form>
  );
}
