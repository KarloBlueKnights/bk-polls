import Link from "next/link";
import { requireMember } from "@/lib/board";

export default async function BoardPage({ params }: { params: Promise<{ ticket: string }> }) {
  const { ticket } = await params;
  const member = await requireMember(ticket);
  const base = `/board/${ticket}`;
  return (
    <>
      <h1>European Board</h1>
      <p>Welcome, <strong>{member.office}</strong>. What would you like to do?</p>
      <ul className="choices">
        <li>
          <Link href={`${base}/request`}>
            <strong>Request a new poll</strong>
            <span>Fill in a form. Your request goes to the webmaster.</span>
          </Link>
        </li>
        <li>
          <Link href={`${base}/results`}>
            <strong>See poll results</strong>
            <span>All finished polls with their results and records.</span>
          </Link>
        </li>
      </ul>
      <p className="hint">This link is personal and valid for 24 hours. Please do not forward it.</p>
    </>
  );
}
