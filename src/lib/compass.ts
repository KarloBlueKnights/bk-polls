import { Client } from "pg";
import type { AudienceKey } from "@/lib/groups";

// Read-only access to the member database. The database role may read only the columns used here.
async function read<T extends object>(sql: string, values: unknown[] = []): Promise<T[]> {
  const url = process.env.COMPASS_DATABASE_URL;
  if (!url) throw new Error("COMPASS_DATABASE_URL is not set");
  const client = new Client({ connectionString: url, connectionTimeoutMillis: 5000, options: "-c default_transaction_read_only=on -c statement_timeout=15000" });
  await client.connect();
  try {
    return (await client.query<T>(sql, values)).rows;
  } finally {
    await client.end();
  }
}

export type Recipient = { email: string; office: string | null; chapter: string | null; country: string | null };
export type Recipients = { people: Recipient[]; unreachable: number };

const ACTIVE = `m."deletedAt" IS NULL AND m."anonymizedAt" IS NULL AND m."membershipEndReason" IS NULL`;
const VALID_EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

export function getCountries() {
  return read<{ id: string; name: string }>(
    `SELECT DISTINCT k.id, k.name FROM countries k JOIN chapters c ON c."countryId" = k.id
     WHERE NOT c."isDemo" AND (c."dissolvedAt" IS NULL OR c."dissolvedAt" > now()) ORDER BY k.name`,
  );
}

// The Chairman approves polls. APPROVER_EMAIL replaces him, for example on the test system.
export async function getApprover(): Promise<string | null> {
  if (process.env.APPROVER_EMAIL) return process.env.APPROVER_EMAIL.toLowerCase();
  const { people } = await getRecipients({ audience: "BOARD", offices: [], countries: [] });
  const chairmen = people.filter((person) => person.office?.trim() === "European Chairman");
  return chairmen.length === 1 ? chairmen[0].email : null;
}

type Row = Recipient & { chapterId: number; reachable: boolean };

const holds = (row: Row, office: string) =>
  row.office === office || (row.office === "SECRETARY / TREASURER" && (office === "SECRETARY" || office === "TREASURER"));

export async function getRecipients(poll: { audience: AudienceKey; offices: string[]; countries: string[] }): Promise<Recipients> {
  let rows: Row[];
  if (poll.audience === "BOARD") {
    rows = await read<Row>(
      `SELECT lower(trim(coalesce(nullif(trim(m.email), ''), u.email))) AS email, u."functionTitle" AS office,
              NULL AS chapter, NULL AS country, 0 AS "chapterId", m."emailUndeliverableSince" IS NULL AS reachable
       FROM users u JOIN members m ON m.id = u."memberId"
       WHERE u.active AND trim(coalesce(u."functionTitle", '')) <> '' AND ${ACTIVE}
         AND u.role IN ('BOARD_MEMBER', 'EC_TREASURER', 'MEMBER_ADMIN', 'SUPER_ADMIN') ORDER BY u.id`,
    );
  } else {
    rows = await read<Row>(
      `SELECT lower(trim(coalesce(m.email, ''))) AS email, m."officerRole" AS office, c."fullName" AS chapter,
              c."countryId" AS country, c.id AS "chapterId",
              (m."emailUndeliverableSince" IS NULL AND NOT m."bulkMailOptOut") AS reachable
       FROM members m JOIN chapters c ON c.id = m."chapterId"
       WHERE ${ACTIVE} AND m."pendingSince" IS NULL AND NOT c."isDemo" AND (c."dissolvedAt" IS NULL OR c."dissolvedAt" > now())
         AND (cardinality($1::text[]) = 0 OR c."countryId" = ANY($1::text[])) ORDER BY m.id`,
      [poll.countries],
    );
  }
  const reachable = (row: Row) => row.reachable && VALID_EMAIL.test(row.email);

  let chosen = rows;
  let unreachable = 0;
  if (poll.audience === "OFFICES" && poll.offices.length === 1 && poll.offices[0] === "PRESIDENT") {
    // One voice per chapter: the president, otherwise the vice president, otherwise the secretary.
    chosen = [];
    for (const chapterId of new Set(rows.map((row) => row.chapterId))) {
      const officers = rows.filter((row) => row.chapterId === chapterId && row.office);
      const ranked = ["PRESIDENT", "VICE PRESIDENT", "SECRETARY"].flatMap((office) => officers.filter((row) => holds(row, office)));
      const first = ranked.find(reachable);
      if (first) chosen.push(first);
      else if (ranked.length > 0) unreachable += 1;
    }
  } else if (poll.audience === "OFFICES") {
    chosen = rows.filter((row) => poll.offices.some((office) => holds(row, office)));
  }

  const people = new Map<string, Recipient>();
  for (const row of chosen) {
    if (!reachable(row)) unreachable += 1;
    else if (!people.has(row.email)) people.set(row.email, { email: row.email, office: row.office, chapter: row.chapter, country: row.country });
  }
  return { people: [...people.values()], unreachable };
}
