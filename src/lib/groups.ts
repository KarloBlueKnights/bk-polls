export const AUDIENCES = {
  BOARD: "European Board",
  OFFICES: "Chapter offices",
  ALL_MEMBERS: "All members",
} as const;
export type AudienceKey = keyof typeof AUDIENCES;

export const OFFICES: Record<string, string> = {
  PRESIDENT: "President",
  "VICE PRESIDENT": "Vice President",
  SECRETARY: "Secretary",
  TREASURER: "Treasurer",
  QUARTERMASTER: "Quartermaster",
  WEBMASTER: "Webmaster",
  DIRECTOR: "Director",
  "PAST PRESIDENT": "Past President",
  "ROAD CAPTAIN": "Road Captain",
  AUDITOR: "Auditor",
  CHAPLAIN: "Chaplain",
};

export const SMALL_GROUP = 10;

export function describeGroup(poll: { audience: AudienceKey; offices: string[]; countries: string[] }): string {
  const who = poll.audience === "OFFICES" ? poll.offices.map((o) => OFFICES[o] ?? o).join(", ") || "no office chosen" : AUDIENCES[poll.audience];
  if (poll.audience === "BOARD") return who;
  return `${who} in ${poll.countries.length > 0 ? poll.countries.join(", ") : "all countries"}`;
}
