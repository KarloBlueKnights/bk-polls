#!/bin/bash
# Gives this tool read-only access to a few columns of the COMPASS database on the same server.
# Usage (as root): bash scripts/connect-compass.sh /var/www/<compass folder>
set -euo pipefail
cd "$(dirname "$0")/.."
SOURCE="${1:?Please name the COMPASS folder}/.env"
[ -r "$SOURCE" ] || { echo "Not found: $SOURCE"; exit 1; }
read -r DB PORT < <(node -e '
process.loadEnvFile(process.argv[1]);
const u = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) { console.error("The COMPASS database is not on this server."); process.exit(1); }
console.log(u.pathname.slice(1), u.port || 5432);' "$SOURCE")
[[ "$DB" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "Unexpected database name"; exit 1; }
echo "COMPASS database: $DB"
PW=$(openssl rand -hex 24)
(cd /tmp && runuser -u postgres -- psql -q -p "$PORT" -d "$DB" -v ON_ERROR_STOP=1 --single-transaction) <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'polls_reader') THEN CREATE ROLE polls_reader LOGIN; END IF;
END \$\$;
ALTER ROLE polls_reader PASSWORD '$PW' CONNECTION LIMIT 10;
ALTER ROLE polls_reader SET default_transaction_read_only = on;
GRANT CONNECT ON DATABASE "$DB" TO polls_reader;
GRANT USAGE ON SCHEMA public TO polls_reader;
GRANT SELECT (id, email, role, active, "memberId", "functionTitle") ON users TO polls_reader;
GRANT SELECT (id, "chapterId", email, "officerRole", "deletedAt", "anonymizedAt", "membershipEndReason", "emailUndeliverableSince", "bulkMailOptOut", "pendingSince") ON members TO polls_reader;
GRANT SELECT (id, "countryId", "fullName", "isDemo", "dissolvedAt") ON chapters TO polls_reader;
GRANT SELECT (id, name) ON countries TO polls_reader;
SQL
URL="postgresql://polls_reader:$PW@127.0.0.1:$PORT/$DB"
umask 077
{ grep -v '^COMPASS_DATABASE_URL=' .env || true; echo "COMPASS_DATABASE_URL=\"$URL\""; } > .env.new
mv .env.new .env
echo "Members visible: $(psql "$URL" -tAc 'SELECT count(id) FROM members')"
for forbidden in 'SELECT "passwordHash" FROM users LIMIT 1' 'SELECT "lastName" FROM members LIMIT 1' 'UPDATE members SET email = email WHERE false'; do
  if psql "$URL" -tAc "$forbidden" >/dev/null 2>&1; then echo "PROBLEM, this should not be possible: $forbidden"; exit 1; fi
done
echo "OK: passwords and names cannot be read, nothing can be changed."
