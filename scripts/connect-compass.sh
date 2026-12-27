#!/bin/bash
# Lets this tool read a few columns of the COMPASS database on the same server.
# Everything is set up on the side of the polls database. COMPASS itself is not
# changed, so its backups and its emergency restore are not affected.
# Usage (as root): bash scripts/connect-compass.sh /var/www/<compass folder>
set -euo pipefail
cd "$(dirname "$0")/.."
SOURCE="${1:?Please name the COMPASS folder}/.env"
[ -r "$SOURCE" ] || { echo "Not found: $SOURCE"; exit 1; }
address() {
  node -e '
process.loadEnvFile(process.argv[1]);
const u = new URL(process.env.DATABASE_URL);
if (!["localhost", "127.0.0.1", "[::1]"].includes(u.hostname)) { console.error("The database is not on this server."); process.exit(1); }
console.log(u.pathname.slice(1), u.port || 5432, u.username);' "$1"
}
read -r DB PORT _ < <(address "$SOURCE")
read -r OWN OWNPORT OWNER < <(address .env)
for name in "$DB" "$OWN" "$OWNER"; do [[ "$name" =~ ^[A-Za-z0-9_-]+$ ]] || { echo "Unexpected name"; exit 1; }; done
[ "$PORT" = "$OWNPORT" ] || { echo "Both databases must run in the same PostgreSQL server"; exit 1; }
SOCKET="${PGSOCKET:-/var/run/postgresql}"
admin() { (cd /tmp && runuser -u postgres -- psql -X -q -h "$SOCKET" -p "$PORT" -v ON_ERROR_STOP=1 "$@"); }
echo "COMPASS database: $DB, read from: $OWN"

admin -d "$OWN" --single-transaction <<SQL
SET client_min_messages = warning;
CREATE EXTENSION IF NOT EXISTS postgres_fdw;
DROP SCHEMA IF EXISTS compass CASCADE;
DROP SCHEMA IF EXISTS compass_source CASCADE;
DROP SERVER IF EXISTS compass CASCADE;
CREATE SERVER compass FOREIGN DATA WRAPPER postgres_fdw
  OPTIONS (host '$SOCKET', port '$PORT', dbname '$DB', updatable 'false', keep_connections 'off');
CREATE USER MAPPING FOR postgres SERVER compass OPTIONS (user 'postgres');
CREATE SCHEMA compass_source;
CREATE FOREIGN TABLE compass_source.users (id int, email text, role text, active boolean, "memberId" int, "functionTitle" text)
  SERVER compass OPTIONS (schema_name 'public', table_name 'users');
CREATE FOREIGN TABLE compass_source.members (id int, "chapterId" int, email text, "officerRole" text, "deletedAt" timestamp, "anonymizedAt" timestamp,
  "membershipEndReason" text, "emailUndeliverableSince" timestamp, "bulkMailOptOut" boolean, "pendingSince" date)
  SERVER compass OPTIONS (schema_name 'public', table_name 'members');
CREATE FOREIGN TABLE compass_source.chapters (id int, "countryId" text, "fullName" text, "isDemo" boolean, "dissolvedAt" timestamp)
  SERVER compass OPTIONS (schema_name 'public', table_name 'chapters');
CREATE FOREIGN TABLE compass_source.countries (id text, name text) SERVER compass OPTIONS (schema_name 'public', table_name 'countries');
CREATE SCHEMA compass;
CREATE VIEW compass.users AS SELECT * FROM compass_source.users;
CREATE VIEW compass.members AS SELECT * FROM compass_source.members;
CREATE VIEW compass.chapters AS SELECT * FROM compass_source.chapters;
CREATE VIEW compass.countries AS SELECT * FROM compass_source.countries;
GRANT USAGE ON SCHEMA compass TO "$OWNER";
GRANT SELECT ON ALL TABLES IN SCHEMA compass TO "$OWNER";
SQL

# An earlier version created a user inside COMPASS. Remove it completely.
if [ "$(admin -d "$DB" -tAc "SELECT count(*) FROM pg_roles WHERE rolname = 'polls_reader'")" = "1" ]; then
  admin -d "$DB" -c 'DROP OWNED BY polls_reader' -c 'DROP ROLE polls_reader'
  echo "Removed the former user polls_reader from COMPASS"
fi
if grep -q '^COMPASS_DATABASE_URL=' .env; then
  (umask 077; grep -v '^COMPASS_DATABASE_URL=' .env > .env.new; mv .env.new .env)
fi

URL=$(node -e 'process.loadEnvFile(".env"); console.log(process.env.DATABASE_URL.split("?")[0])')
echo "Members visible: $(psql "$URL" -X -tAc 'SELECT count(id) FROM compass.members')"
for forbidden in 'SELECT "passwordHash" FROM compass.users' 'SELECT "lastName" FROM compass.members' 'SELECT id FROM compass_source.members' \
  'UPDATE compass.members SET email = email WHERE false' 'IMPORT FOREIGN SCHEMA public FROM SERVER compass INTO public'; do
  if psql "$URL" -X -tAc "$forbidden" >/dev/null 2>&1; then echo "PROBLEM, this should not be possible: $forbidden"; exit 1; fi
done
if [ "$(admin -d "$DB" -tAc "SELECT count(*) FROM pg_shdepend d JOIN pg_roles r ON r.oid = d.refobjid WHERE d.refclassid = 'pg_authid'::regclass AND r.rolname IN ('polls_reader', '$OWNER') AND d.dbid = (SELECT oid FROM pg_database WHERE datname = '$DB')")" != "0" ]; then
  echo "PROBLEM: COMPASS contains rights of the polls tool"; exit 1
fi
echo "OK: passwords and names cannot be read, nothing can be changed, COMPASS itself is untouched."
