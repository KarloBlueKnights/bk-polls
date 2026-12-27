import type { Metadata } from "next";
import { EmailForm } from "./email-form";

export const metadata: Metadata = { title: "European Board, Conference Polls" };

const PROBLEMS: Record<string, string> = {
  expired: "Your link has expired. Please ask for a new one.",
  database: "The member database cannot be reached at the moment. Please try again later.",
};

export default async function BoardEntryPage({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const problem = PROBLEMS[String((await searchParams).problem)];
  return (
    <div className="narrow">
      {problem && <p className="note">{problem}</p>}
      <EmailForm />
    </div>
  );
}
