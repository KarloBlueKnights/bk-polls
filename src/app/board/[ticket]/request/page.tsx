import Link from "next/link";
import { MIN_DAYS, requireMember } from "@/lib/board";
import { getCountries } from "@/lib/compass";
import { dayOf } from "@/lib/polls";
import { RequestForm } from "./form";

export default async function RequestPage({ params }: { params: Promise<{ ticket: string }> }) {
  const { ticket } = await params;
  const sender = await requireMember(ticket);
  const countries = await getCountries().catch(() => null);
  return (
    <>
      <p><Link href={`/board/${ticket}`}>← European Board</Link></p>
      {countries ? (
        <RequestForm ticket={ticket} sender={sender} countries={countries} firstDay={dayOf(new Date(Date.now() + MIN_DAYS * 86_400_000))} />
      ) : (
        <p className="error">The member database cannot be reached at the moment. Please try again later.</p>
      )}
    </>
  );
}
