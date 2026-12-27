import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { sameText, sha256, sign } from "@/lib/crypto";

const COOKIE = "polls_session";
const MAX_AGE = 8 * 60 * 60;

function secret(): string {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("SESSION_SECRET is missing or too short");
  return value;
}

// Changes with the password, so a new password ends every old session.
const stamp = (passwordHash: string) => sha256(passwordHash).slice(0, 16);

export async function startSession(user: { id: number; passwordHash: string }) {
  const body = `${user.id}.${Math.floor(Date.now() / 1000) + MAX_AGE}.${stamp(user.passwordHash)}`;
  (await cookies()).set(COOKIE, `${body}.${sign(body, secret())}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.COOKIE_SECURE !== "false",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser() {
  const parts = (await cookies()).get(COOKIE)?.value.split(".");
  if (parts?.length !== 4) return null;
  const [id, expires, userStamp, signature] = parts;
  if (!sameText(signature, sign(`${id}.${expires}.${userStamp}`, secret()))) return null;
  if (Number(expires) * 1000 < Date.now()) return null;
  const user = await getDb().user.findUnique({ where: { id: Number(id) } });
  if (!user?.active || !user.passwordHash || stamp(user.passwordHash) !== userStamp) return null;
  return { id: user.id, name: user.name, email: user.email };
}

export async function requireAdmin() {
  return (await currentUser()) ?? redirect("/login");
}
