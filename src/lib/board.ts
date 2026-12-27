import { redirect } from "next/navigation";
import { getRecipients, type Recipient } from "@/lib/compass";
import { sameText, sign } from "@/lib/crypto";
import { isTest } from "@/lib/mail";
import { getPoll, isOver } from "@/lib/polls";

export const MIN_DAYS = 7;
export const MAX_FILES = 5;
const HOURS = 24;

// The address for the Board. It never changes and is not secret: behind it, everybody has to identify by email.
export const boardUrl = () => `${process.env.BASE_URL}/board`;

// The members of the European Board, or null if the member database does not answer.
// The member database of the test system may have no Board. Then the addresses in MAIL_ALLOWLIST stand in for it.
export async function getBoard(): Promise<Recipient[] | null> {
  const board = await getRecipients({ audience: "BOARD", offices: [], countries: [] }).catch(() => null);
  if (board?.people.length === 0 && isTest()) {
    const testers = (process.env.MAIL_ALLOWLIST ?? "").toLowerCase().split(/[\s,;]+/).filter(Boolean);
    return testers.map((email) => ({ email, office: "Test member of the Board", chapter: null, country: null }));
  }
  return board && board.people.filter((person) => person.office);
}

// The temporary link proves that somebody can read the mails of a Board member. It does not contain the address.
function proof(email: string, expires: number): string {
  const secret = process.env.LINK_SECRET;
  if (!secret || secret.length < 32) throw new Error("LINK_SECRET is missing or too short");
  return sign(`board:${email}:${expires}`, secret);
}
export function ticketUrl(email: string): string {
  const expires = Math.floor(Date.now() / 1000) + HOURS * 3600;
  return `${boardUrl()}/${expires}.${proof(email, expires)}`;
}

// Undefined: the link is wrong or too old, or the person has left the Board. Null: the member database does not answer.
export async function findMember(ticket: string): Promise<Recipient | null | undefined> {
  const [time, signature] = ticket.split(".");
  const expires = Number(time);
  if (!signature || !Number.isInteger(expires) || expires * 1000 < Date.now()) return undefined;
  const board = await getBoard();
  return board && board.find((person) => sameText(signature, proof(person.email, expires)));
}

// For every page behind the temporary link.
export async function requireMember(ticket: string): Promise<{ email: string; office: string }> {
  const member = await findMember(ticket);
  if (!member) redirect(`/board?problem=${member === null ? "database" : "expired"}`);
  return { email: member.email, office: member.office ?? "" };
}

// The Board sees a poll only after its end. Until then the usual rules for interim results apply to everybody.
export async function getFinishedPoll(id: string) {
  const poll = await getPoll(Number(id));
  return poll && (isOver(poll) || poll.status === "CANCELLED") ? poll : null;
}
