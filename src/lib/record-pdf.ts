import { join } from "node:path";
import PDFDocument from "pdfkit";
import { getDb } from "@/lib/db";
import { describeGroup } from "@/lib/groups";
import { isTest } from "@/lib/mail";
import { longDate, type FullPoll } from "@/lib/polls";
import { privacyText } from "@/lib/texts";

const FONTS = join(process.cwd(), "node_modules/@expo-google-fonts/overpass");
const NAVY = "#1a3a6b";
const GOLD = "#d4a017";
const RED = "#b3151c";
const TEXT = "#22282e";
const GREY = "#59636d";
const LEFT = 56;
const WIDTH = 595.28 - 2 * LEFT;
const BOTTOM = 841.89 - 70;

const EVENTS: Record<string, string> = {
  POLL_CREATED: "Draft created by the administrator",
  POLL_REQUESTED: "Requested by a member of the European Board",
  APPROVAL_REQUESTED: "Approval requested from the Chairman",
  APPROVAL_DECLINED: "Sent back by the Chairman",
  APPROVAL_WITHDRAWN: "Request for approval withdrawn",
  POLL_STARTED: "Poll started",
  REMINDER_SENT: "Reminder sent to those who had not voted",
  POLL_CANCELLED: "Poll cancelled by the administrator",
  POLL_ENDED_TEST: "Ended early on the test system",
};

export async function buildRecord(poll: FullPoll): Promise<Buffer> {
  const db = getDb();
  const where = { pollId: poll.id };
  const eligible = await db.participant.count({ where });
  const invited = await db.participant.count({ where: { ...where, invitedAt: { not: null } } });
  const voted = await db.participant.count({ where: { ...where, hasVoted: true } });
  const log = await db.auditLog.findMany({ where: { ...where, action: { in: Object.keys(EVENTS) } }, orderBy: { id: "asc" } });
  const open = poll.anonymous
    ? []
    : await db.openVote.findMany({ where: { participant: where }, include: { participant: { select: { office: true, chapter: true } } } });
  const cancelled = poll.status === "CANCELLED";

  const doc = new PDFDocument({
    size: "A4",
    margins: { top: 56, bottom: 70, left: LEFT, right: LEFT },
    bufferPages: true,
    font: join(FONTS, "400Regular/Overpass_400Regular.ttf"),
    info: { Title: `Record of poll ${poll.id}: ${poll.title}`, Author: "Blue Knights European Conference", Subject: "Poll record" },
  });
  doc.registerFont("normal", join(FONTS, "400Regular/Overpass_400Regular.ttf"));
  doc.registerFont("bold", join(FONTS, "700Bold/Overpass_700Bold.ttf"));
  const chunks: Buffer[] = [];
  doc.on("data", (chunk: Buffer) => chunks.push(chunk));
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });

  const room = (height: number) => {
    if (doc.y + height > BOTTOM) doc.addPage();
  };
  const heading = (text: string) => {
    room(60);
    doc.moveDown(1).font("bold").fontSize(14).fillColor(NAVY).text(text, LEFT, doc.y, { width: WIDTH });
    doc.moveDown(0.35);
  };
  const body = (text: string, color = TEXT) =>
    doc.font("normal").fontSize(10.5).fillColor(color).text(text, LEFT, doc.y, { width: WIDTH, lineGap: 2.5, paragraphGap: 5 });
  const fact = (name: string, value: string) => {
    const height = Math.max(16, doc.font("normal").fontSize(10.5).heightOfString(value, { width: WIDTH - 150, lineGap: 2 })) + 3;
    room(height);
    const y = doc.y;
    doc.font("bold").fontSize(10.5).fillColor(TEXT).text(name, LEFT, y, { width: 140 });
    doc.font("normal").text(value, LEFT + 150, y, { width: WIDTH - 150, lineGap: 2 });
    doc.x = LEFT;
    doc.y = y + height;
  };

  // Title, with a band in front that says so when this is only a test
  if (isTest()) {
    const top = doc.y;
    doc.rect(LEFT, top, WIDTH, 26).fill(RED);
    doc.font("bold").fontSize(12).fillColor("#ffffff").text("TEST: this is not a real poll", LEFT + 12, top + 8, { width: WIDTH - 24, lineBreak: false });
    doc.x = LEFT;
    doc.y = top + 38;
  }
  const inner = WIDTH - 40;
  const titleHeight = doc.font("bold").fontSize(18).heightOfString(poll.title, { width: inner });
  const top = doc.y;
  const height = titleHeight + 42;
  doc.rect(LEFT, top, WIDTH, height).fill(NAVY);
  doc.rect(LEFT, top, 5, height).fill(GOLD);
  doc.font("normal").fontSize(10).fillColor("#f0c040").text(`Record of poll no. ${poll.id}, Blue Knights European Conference`, LEFT + 22, top + 14, { width: inner });
  doc.font("bold").fontSize(18).fillColor("#ffffff").text(poll.title, LEFT + 22, top + 30, { width: inner });
  doc.x = LEFT;
  doc.y = top + height + 16;

  fact("Status", cancelled ? "Cancelled, no result" : "Closed, final result");
  fact("Target group", describeGroup(poll));
  if (poll.startedAt) fact("Started", longDate(poll.startedAt));
  if (cancelled && poll.closedAt) fact("Cancelled", longDate(poll.closedAt));
  else if (poll.endsAt) fact("Ended", longDate(poll.endsAt));
  fact("Approval", poll.approvedAt ? `By the Chairman, ${longDate(poll.approvedAt)}` : poll.audience === "BOARD" ? "Not required for polls within the European Board" : "None (test run)");
  fact("Entitled to vote", `${eligible}`);
  fact("Invitations sent", `${invited} by email`);
  fact("Votes cast", `${voted}${eligible ? ` (${Math.round((voted / eligible) * 100)} %)` : ""}`);
  fact("Secrecy", privacyText(poll.anonymous).replace("you voted", "a person voted").replace("you chose", "the person chose").replace("Your answers", "The answers").replace("your office", "the office"));
  if (poll.cancelReason) fact("Reason", poll.cancelReason);

  heading(cancelled ? "Questions" : "Result");
  for (const [index, question] of poll.questions.entries()) {
    room(70);
    doc.font("bold").fontSize(11.5).fillColor(TEXT).text(`${index + 1}. ${question.text}`, LEFT, doc.y, { width: WIDTH, lineGap: 1.5 });
    if (question.multiple) body("More than one answer was possible.", GREY);
    doc.moveDown(0.35);
    for (const option of question.options) {
      const who = open
        .filter((vote) => vote.optionId === option.id)
        .map(({ participant: p }) => [p.office, p.chapter].filter(Boolean).join(", ") || "not specified");
      const labelHeight = doc.font("normal").fontSize(10.5).heightOfString(option.text, { width: WIDTH - 90 });
      room(labelHeight + 22);
      const y = doc.y;
      doc.fillColor(TEXT).text(option.text, LEFT, y, { width: WIDTH - 90 });
      if (!cancelled) {
        const share = voted ? option.votes / voted : 0;
        doc.font("bold").text(`${option.votes} (${Math.round(share * 100)} %)`, LEFT + WIDTH - 85, y, { width: 85, align: "right" });
        doc.rect(LEFT, y + labelHeight + 3, WIDTH, 8).fill("#e8ecef");
        if (share > 0) doc.rect(LEFT, y + labelHeight + 3, WIDTH * Math.min(1, share), 8).fill(NAVY);
        doc.y = y + labelHeight + 19;
      } else doc.y = y + labelHeight + 6;
      doc.x = LEFT;
      if (who.length > 0) body(`Chosen by: ${who.join("; ")}`, GREY);
    }
    doc.moveDown(0.5);
  }

  heading("Text shown to the voters");
  body(poll.intro);
  if (poll.documents.length > 0) {
    heading("Documents shown to the voters");
    for (const document of poll.documents) {
      room(34);
      body(`${document.title} (PDF, ${Math.max(1, Math.round(document.size / 1024))} KB)`);
      doc.font("normal").fontSize(8.5).fillColor(GREY).text(`SHA-256 ${document.sha256}`, LEFT, doc.y - 4, { width: WIDTH });
      doc.moveDown(0.5);
    }
  }
  heading("Course of events");
  for (const entry of log) fact(longDate(entry.at).replace(" (Berlin time)", ""), EVENTS[entry.action]);
  doc.moveDown(0.6);
  body("All times are Berlin time. This record was created automatically and is not changed afterwards. Its SHA-256 checksum is kept in the polls system and was sent by email together with a copy of this file.", GREY);

  const { count } = doc.bufferedPageRange();
  for (let page = 0; page < count; page++) {
    doc.switchToPage(page);
    doc.page.margins.bottom = 0;
    doc.font("normal").fontSize(8.5).fillColor(GREY).text(`Poll no. ${poll.id}, created ${longDate(new Date())}`, LEFT, 841.89 - 44, { width: WIDTH - 90, lineBreak: false });
    doc.text(`Page ${page + 1} of ${count}`, LEFT + WIDTH - 90, 841.89 - 44, { width: 90, align: "right", lineBreak: false });
  }
  doc.end();
  return finished;
}
