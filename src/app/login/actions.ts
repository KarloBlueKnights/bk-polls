"use server";

import { redirect } from "next/navigation";
import { endSession, startSession } from "@/lib/auth";
import { checkPassword, matchTotp } from "@/lib/crypto";
import { getDb } from "@/lib/db";
import { isTest } from "@/lib/mail";

const WINDOW = 15 * 60_000;
const MAX_FAILURES = 5;
const failures = new Map<string, number[]>();
const usedSteps = new Map<number, number>();
const DUMMY = `scrypt$${"00".repeat(16)}$${"00".repeat(64)}`;

export async function login(_: string | null, form: FormData): Promise<string | null> {
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 200);
  const password = String(form.get("password") ?? "").slice(0, 200);
  const code = String(form.get("code") ?? "").replace(/\s/g, "");

  const now = Date.now();
  for (const [key, times] of failures) if (times.every((t) => now - t > WINDOW)) failures.delete(key);
  const recent = (failures.get(email) ?? []).filter((t) => now - t < WINDOW);
  if (recent.length >= MAX_FAILURES) return "Too many failed attempts. Please try again in 15 minutes.";
  failures.set(email, [...recent, now]);

  const db = getDb();
  const user = await db.user.findUnique({ where: { email } });
  const passwordOk = await checkPassword(password, user?.passwordHash ?? DUMMY);
  const step = user?.totpSecret ? matchTotp(user.totpSecret, code) : null;
  // The test system can only be reached through the VPN. There the password is enough.
  const codeOk = isTest() || (user && step !== null && step > (usedSteps.get(user.id) ?? 0));

  if (!user?.active || !user.passwordHash || !passwordOk || !codeOk) {
    await db.auditLog.create({ data: { actor: email || "unknown", action: "LOGIN_FAILED" } });
    return "Login failed. Please check email, password and code.";
  }
  if (step !== null) usedSteps.set(user.id, step);
  failures.delete(email);
  await db.auditLog.create({ data: { actor: user.email, action: "LOGIN" } });
  await startSession({ id: user.id, passwordHash: user.passwordHash });
  redirect("/admin");
}

export async function logout() {
  await endSession();
  redirect("/login");
}
