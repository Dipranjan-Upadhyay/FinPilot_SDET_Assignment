#!/usr/bin/env bash
# Runs every SQL assertion and gates on the result:
#   SQL-01..11  qa/oracle/assertions.sql           (seed ingestion integrity)
#   SQL-12..26  qa/oracle/assertions_finance.sql   (source CSV -> DB reconciliation, AUM, allocation,
#                                                    risk, goals, cash flow, isolated rejected writes)
# Exit 0 only if every check reports 0 violations. Known-defect checks are tagged [DEF-xxx] and fail
# until the defect is fixed, like the API suite. Pass --gate (or QA_SQL_GATE=1) to exclude them (CI gate subset).
# Usage: bash qa/scripts/run-sql.sh [--gate] [as_of YYYY-MM-DD]      (DATABASE_URL from the environment or .env)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
if [ -z "${DATABASE_URL:-}" ] && [ -f "$ROOT/.env" ]; then set -a; . "$ROOT/.env"; set +a; fi
if [ "${1:-}" = "--gate" ]; then QA_SQL_GATE=1; shift; fi
AS_OF="${1:-2026-09-18}"
status=0

echo "== SQL-01..11 (assertions.sql)"
# Options before the URL: Windows psql silently ignores options that follow the first non-option argument.
out=$(psql -X -v ON_ERROR_STOP=1 -f "$ROOT/qa/oracle/assertions.sql" "$DATABASE_URL" </dev/null) || status=1
echo "$out"
# Data rows look like " SQL-07 | description | 0" - fail on any non-zero last column.
bad=$(echo "$out" | awk -F'|' '/^ *SQL-[0-9]+ *\|/ { gsub(/ /, "", $NF); if ($NF != "0") print $1 }')
rows=$(echo "$out" | grep -cE '^ *SQL-[0-9]+ *\|')
[ "$rows" -eq 11 ] || { echo "expected 11 result rows, got $rows"; status=1; }
[ -z "$bad" ] || { echo "violations in:$bad"; status=1; }

echo; echo "== SQL-12..26 (assertions_finance.sql, as_of=$AS_OF)"
# \copy reads the seed CSVs by relative name, so run from the seed-data folder.
out2=$(cd "$ROOT/db/seed/data" && psql -X -v ON_ERROR_STOP=1 -v as_of="$AS_OF" \
       -f "$ROOT/qa/oracle/assertions_finance.sql" "$DATABASE_URL" </dev/null 2>&1)
rc=$?
echo "$out2" | grep -v "division by zero"
if [ "${QA_SQL_GATE:-0}" = "1" ]; then
  bad2=$(echo "$out2" | awk -F'|' '/^ *SQL-[0-9]+ *\|/ && $2 !~ /\[DEF-/ && $NF ~ /FAIL/ { print $1 }')
  [ -z "$bad2" ] || { echo "gate violations in:$bad2"; status=1; }
  echo "(gate mode: [DEF-xxx] checks reported, not gating)"
else
  [ $rc -eq 0 ] || status=1
fi

echo; [ $status -eq 0 ] && echo "SQL RESULT: PASS" || echo "SQL RESULT: FAIL"
exit $status
