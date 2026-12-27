import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { getCountries } from "@/lib/compass";
import { dayOf, getPoll } from "@/lib/polls";
import { Documents } from "./documents";
import { Editor } from "./editor";

export default async function EditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const poll = await getPoll(Number((await params).id));
  if (!poll) notFound();
  if (poll.status !== "DRAFT") redirect(`/admin/polls/${poll.id}/preview`);
  return (
    <>
      <p><Link href="/admin">← All polls</Link></p>
      {poll.approvalNote && (
        <section className="note">
          <strong>Sent back by the Chairman</strong>
          <p className="text">{poll.approvalNote}</p>
        </section>
      )}
      {poll.requestedBy && <p className="note">Requested by: <strong>{poll.requestedBy}</strong></p>}
      <Editor
        id={poll.id}
        allCountries={await getCountries().catch(() => null)}
        initial={{
          title: poll.title,
          intro: poll.intro,
          audience: poll.audience,
          offices: poll.offices,
          countries: poll.countries,
          anonymous: poll.anonymous,
          endDay: dayOf(poll.endsAt),
          questions: poll.questions.map((q) => ({
            text: q.text,
            multiple: q.multiple,
            answers: q.options.map((o) => o.text).join("\n"),
          })),
        }}
      >
        <Documents pollId={poll.id} documents={poll.documents.map(({ id, title, size }) => ({ id, title, size }))} />
      </Editor>
    </>
  );
}
