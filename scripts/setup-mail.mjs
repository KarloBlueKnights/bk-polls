// Asks for the mail settings, checks the login and writes them to .env.
// Usage: node scripts/setup-mail.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import nodemailer from "nodemailer";

let muted = false;
const output = new Writable({ write(chunk, _, done) { if (!muted) process.stdout.write(chunk); done(); } });
const rl = createInterface({ input: process.stdin, output, terminal: Boolean(process.stdin.isTTY) });
const lines = rl[Symbol.asyncIterator]();
async function ask(text, fallback = "", hidden = false) {
  process.stdout.write(fallback ? `${text} [${fallback}]: ` : `${text}: `);
  muted = hidden;
  const { value, done } = await lines.next();
  muted = false;
  if (hidden) process.stdout.write("\n");
  if (done) process.exit(1);
  return value.trim() || fallback;
}

const values = {
  SMTP_HOST: await ask("SMTP server", "email-smtp.eu-north-1.amazonaws.com"),
  SMTP_PORT: await ask("Port", "587"),
  SMTP_USER: await ask("SMTP user name"),
  SMTP_PASS: await ask("SMTP password (not shown)", "", true),
  MAIL_FROM: await ask("Sender", "Blue Knights European Board <polls@blue-knights.eu>"),
  MAIL_ALLOWLIST: await ask("Test system: mails only to these addresses (comma separated)"),
};
rl.close();
for (const [key, value] of Object.entries(values))
  if (/["\\$`\r\n]/.test(value)) { console.error(`${key} contains a character that is not allowed.`); process.exit(1); }

const port = Number(values.SMTP_PORT);
const transport = nodemailer.createTransport({
  host: values.SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465 && process.env.SMTP_INSECURE !== "true",
  auth: { user: values.SMTP_USER, pass: values.SMTP_PASS }, connectionTimeout: 15000,
});
try {
  await transport.verify();
} catch (error) {
  console.error(`Login failed, nothing was saved: ${error.message}`);
  process.exit(1);
}
const kept = readFileSync(".env", "utf8").split("\n").filter((line) => line && !Object.keys(values).some((key) => line.startsWith(`${key}=`)));
writeFileSync(".env", [...kept, ...Object.entries(values).map(([key, value]) => `${key}="${value}"`), ""].join("\n"), { mode: 0o600 });
console.log("Login works. The settings are saved in .env.");
