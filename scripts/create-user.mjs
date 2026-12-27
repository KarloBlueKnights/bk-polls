// Creates an administrator, or resets password and 2FA of an existing one.
// Usage: node scripts/create-user.mjs
import { randomBytes, scryptSync } from "node:crypto";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import pg from "pg";
import QRCode from "qrcode";

process.loadEnvFile(".env");

let muted = false;
const output = new Writable({
  write(chunk, _, done) {
    if (!muted) process.stdout.write(chunk);
    done();
  },
});
const rl = createInterface({ input: process.stdin, output, terminal: Boolean(process.stdin.isTTY) });
const lines = rl[Symbol.asyncIterator]();

async function ask(text, hidden = false) {
  process.stdout.write(text);
  muted = hidden;
  const { value, done } = await lines.next();
  muted = false;
  if (hidden) process.stdout.write("\n");
  if (done) stop("Cancelled.");
  return value;
}

function stop(text) {
  console.error(text);
  process.exit(1);
}

const email = (await ask("Email: ")).trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) stop("Invalid email address.");
const name = (await ask("Name: ")).trim();
if (!name) stop("Name is required.");
const password = await ask("Password (min. 12 characters, not shown): ", true);
if (password.length < 12) stop("Password is too short.");
if ((await ask("Repeat password: ", true)) !== password) stop("Passwords do not match.");
rl.close();

const salt = randomBytes(16);
const hash = `scrypt$${salt.toString("hex")}$${scryptSync(password, salt, 64).toString("hex")}`;
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const secret = [...randomBytes(32)].map((byte) => alphabet[byte & 31]).join("");

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query(
  `INSERT INTO "User" (email, name, "passwordHash", "totpSecret") VALUES ($1, $2, $3, $4)
   ON CONFLICT (email) DO UPDATE SET name = $2, "passwordHash" = $3, "totpSecret" = $4, active = true`,
  [email, name, hash, secret],
);
await client.query(`INSERT INTO "AuditLog" (actor, action, detail) VALUES ('shell', 'USER_SAVED', $1)`, [email]);
await client.end();

const label = encodeURIComponent(`BKEC Polls:${email}`);
const uri = `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent("BKEC Polls")}`;
console.log(await QRCode.toString(uri, { type: "terminal", small: true }));
console.log(`Scan the code with your authenticator app, or enter this key by hand:\n${secret.match(/.{4}/g).join(" ")}`);
console.log(`\nSaved: ${email}`);
