import { createHash, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { getCountries } from "@/lib/compass";
import { AUDIENCES, OFFICES, type AudienceKey } from "@/lib/groups";
import { endOfDay, UPLOAD_DIR } from "@/lib/polls";

export type Draft = {
  title: string;
  intro: string;
  audience: AudienceKey;
  offices: string[];
  countries: string[];
  anonymous: boolean;
  endDay: string;
  questions: { text: string; multiple: boolean; answers: string }[];
};

export const MAX_PDF = 20 * 1024 * 1024;
export const clean = (value: unknown, max: number) => String(value ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
const texts = (value: unknown) => (Array.isArray(value) ? [...new Set(value.map(String))] : []);

// Checks what was typed in, for the editor and for requests. Returns the values to store, or a text saying what is wrong.
export async function readDraft(draft: Draft) {
  const title = clean(draft.title, 200);
  if (!title) return "Please enter a title.";
  if (!Object.hasOwn(AUDIENCES, draft.audience)) return "Unknown target group.";
  const endsAt = draft.endDay ? endOfDay(String(draft.endDay)) : null;
  if (draft.endDay && !endsAt) return "The end date is not valid.";
  if (!Array.isArray(draft.questions) || draft.questions.length > 30) return "A poll can have up to 30 questions.";

  const questions = draft.questions.map((question) => ({
    text: clean(question.text, 1000),
    multiple: question.multiple === true,
    answers: clean(question.answers, 10_000).split("\n").map((line) => line.trim().slice(0, 300)).filter(Boolean),
  }));
  for (const [index, { answers }] of questions.entries()) {
    if (answers.length > 20) return `Question ${index + 1} has more than 20 answers.`;
    if (new Set(answers.map((a) => a.toLowerCase())).size !== answers.length) return `Question ${index + 1} contains the same answer twice.`;
  }
  const offices = draft.audience === "OFFICES" ? texts(draft.offices).filter((office) => Object.hasOwn(OFFICES, office)) : [];
  const countries = draft.audience === "BOARD" ? [] : texts(draft.countries);
  if (countries.length > 0) {
    const known = new Set((await getCountries().catch(() => [])).map((country) => country.id));
    if (!countries.every((id) => known.has(id))) return "The countries could not be checked in the member database. Please try again.";
  }
  return {
    poll: {
      title,
      intro: clean(draft.intro, 20_000),
      audience: draft.audience,
      offices,
      countries,
      anonymous: draft.audience === "ALL_MEMBERS" || draft.anonymous !== false,
      endsAt,
    },
    questions: questions.map(({ text, multiple, answers }, sortOrder) => ({
      text,
      multiple,
      sortOrder,
      options: { create: answers.map((answer, position) => ({ text: answer, sortOrder: position })) },
    })),
  };
}

// Stores a PDF file. Returns its database entry, or a text saying what is wrong.
export async function storePdf(file: unknown) {
  if (!(file instanceof File) || file.size === 0) return "Please choose a PDF file.";
  if (file.size > MAX_PDF) return "The file is larger than 20 MB.";
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0, 5).toString("latin1") !== "%PDF-") return "Only PDF files are allowed.";
  const storedName = `${randomUUID()}.pdf`;
  await mkdir(UPLOAD_DIR, { recursive: true, mode: 0o700 });
  await writeFile(join(UPLOAD_DIR, storedName), bytes, { mode: 0o600 });
  return {
    title: clean(file.name.replace(/\.pdf$/i, ""), 200) || "Document",
    storedName,
    size: bytes.length,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
