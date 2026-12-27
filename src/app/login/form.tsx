"use client";

import { useActionState } from "react";
import { login } from "./actions";

export function LoginForm() {
  const [error, action, pending] = useActionState(login, null);
  return (
    <form action={action} className="card narrow">
      <div className="sign"><h1>Administration</h1></div>
      <label>
        Email
        <input name="email" type="email" autoComplete="username" required autoFocus />
      </label>
      <label>
        Password
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      <label>
        6-digit code
        <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <button disabled={pending}>{pending ? "Checking …" : "Log in"}</button>
    </form>
  );
}
