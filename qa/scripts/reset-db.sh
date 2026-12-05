#!/usr/bin/env bash
# Drop and rebuild the FinPilot schema, then re-seed. Destroys local data.
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; source .env; set +a
psql "$DATABASE_URL" -q -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;' -c 'DROP SCHEMA IF EXISTS drizzle CASCADE;'
pnpm db:migrate >/dev/null
pnpm db:seed | tail -3
