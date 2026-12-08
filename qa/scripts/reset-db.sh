#!/usr/bin/env bash
# Drop and rebuild the FinPilot schema, then re-seed. Destroys local data.
set -euo pipefail
cd "$(dirname "$0")/../.."
# .env is optional: in Docker and CI the variables come from the environment.
if [ -f .env ]; then set -a; source .env; set +a; fi
: "${DATABASE_URL:?DATABASE_URL is not set (copy .env.example to .env, or export it)}"
# Options before the URL: Windows psql ignores options after the first non-option argument.
psql -X -q -v ON_ERROR_STOP=1 -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;' -c 'DROP SCHEMA IF EXISTS drizzle CASCADE;' "$DATABASE_URL" </dev/null
pnpm db:migrate >/dev/null
pnpm db:seed | tail -3
