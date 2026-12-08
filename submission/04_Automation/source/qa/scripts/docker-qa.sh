#!/usr/bin/env bash
# Entrypoint of the QA runner image (qa/Dockerfile). Runs the steps of .github/workflows/qa.yml
# against the postgres / api / web containers of docker-compose.yml.
#
#   gate            lint, type-check, unit (minus [DEF-xxx]), reset+migrate+seed, existing API e2e,
#                   smoke, finance oracle, SQL assertions, API black-box (gate subset).
#                   Stops at the first failing step; non-zero exit on failure.
#   known-defects   full API suite incl. [DEF-xxx] reproductions, then Playwright UI E2E.
#                   Runs every step; non-zero exit if any failed (expected while defects are open).
#   all (default)   gate, then known-defects. Exit code is the gate's, as in CI
#                   (known-defects is reported, not blocking).
#   anything else   executed as a command, e.g. `bash` or `pnpm --filter @finpilot/qa test:ui`.
#
# Reports (JUnit, JSON, Playwright HTML, logs) are written to qa/reports.
set -uo pipefail
cd "$(dirname "$0")/../.."

: "${DATABASE_URL:?DATABASE_URL must be set}"
export QA_API_URL=${QA_API_URL:-http://api:3001/api/v1}
export QA_WEB_URL=${QA_WEB_URL:-http://localhost:3000}
GATE='^(?!.*\[DEF).*$'
REPORTS=qa/reports
LOG=$REPORTS/docker-qa.log
mkdir -p "$REPORTS"

# The web container runs NODE_ENV=production, so its session cookie is `Secure`. Chromium only
# stores Secure cookies from https or http://localhost, not http://web:3000. Forward
# localhost:3000 -> web:3000 so the browser sees a localhost origin.
if [ -n "${QA_WEB_UPSTREAM:-}" ]; then
  socat TCP-LISTEN:3000,fork,reuseaddr "TCP:${QA_WEB_UPSTREAM}" &
fi

FAILED=()
step() { # step <strict 0|1> <name> <cmd...>
  local strict=$1 name=$2; shift 2
  echo "### STEP: $name  ($(date -u +%T))" | tee -a "$LOG"
  if "$@" 2>&1 | tee -a "$LOG"; then
    echo "    PASS: $name" | tee -a "$LOG"
  else
    echo "    FAIL: $name" | tee -a "$LOG"
    FAILED+=("$name")
    [ "$strict" = 1 ] && return 1
  fi
  return 0
}

wait_for() { # wait_for <url> <seconds>
  echo "waiting for $1 ..."
  for _ in $(seq 1 "$2"); do curl -sf -o /dev/null "$1" && return 0; sleep 1; done
  echo "timed out waiting for $1" >&2; return 1
}

reset_db() { bash qa/scripts/reset-db.sh; }
smoke() {
  curl -sf "$QA_API_URL/health" && echo &&
  curl -sf -o /dev/null -X POST "$QA_API_URL/auth/login" -H 'content-type: application/json' \
    -d '{"email":"viewer@finpilot.test","password":"Viewer#2026"}'
}
oracle_fixture() { python3 qa/oracle/oracle.py fixture | tee "$REPORTS/oracle-fixture.json"; }
sql_assertions() {
  psql "$DATABASE_URL" -tA -F, -f qa/oracle/assertions.sql | tee "$REPORTS/sql-assertions.csv" &&
  ! awk -F, 'NF==3 && $3 != 0' "$REPORTS/sql-assertions.csv" | grep -q .
}
unit_api() {
  pnpm --fail-if-no-match --filter api exec vitest run -t "$GATE" \
    --reporter=default --reporter=junit --outputFile.junit=../../qa/reports/api-unit-junit.xml
}
unit_web() {
  pnpm --fail-if-no-match --filter @finpilot/web exec vitest run -t "$GATE" \
    --reporter=default --reporter=junit --outputFile.junit=../../qa/reports/web-unit-junit.xml
}
blackbox_gate() {
  # Let the API's global rate-limit window (100 req/min) reset after the steps above.
  sleep "${QA_THROTTLE_COOLDOWN:-61}"
  pnpm --fail-if-no-match --filter @finpilot/qa exec vitest run -t "$GATE"
}

run_gate() {
  wait_for "$QA_API_URL/health" 180 || return 1
  step 1 "lint"                         pnpm lint                                         &&
  step 1 "type-check"                   pnpm type-check                                   &&
  step 1 "unit api (gate)"              unit_api                                          &&
  step 1 "unit web (gate)"              unit_web                                          &&
  step 1 "reset + migrate + seed"       reset_db                                          &&
  step 1 "existing api e2e"             pnpm --fail-if-no-match --filter api test:e2e     &&
  step 1 "smoke"                        smoke                                             &&
  step 1 "oracle fixture"               oracle_fixture                                    &&
  step 1 "sql assertions"               sql_assertions                                    &&
  step 1 "api black-box (gate)"         blackbox_gate
}

run_known_defects() {
  wait_for "$QA_API_URL/health" 180 || return 1
  wait_for "$QA_WEB_URL/login" 180 || return 1
  step 0 "reset + migrate + seed"       reset_db
  step 0 "full API suite incl. [DEF-xxx]" pnpm --fail-if-no-match --filter @finpilot/qa test:api
  step 0 "reset + migrate + seed"       reset_db
  step 0 "UI E2E (Playwright)"          pnpm --fail-if-no-match --filter @finpilot/qa test:ui
  [ ${#FAILED[@]} -eq 0 ]
}

summary() { # summary <label> <status>
  if [ "$2" = 0 ]; then echo "QA RESULT ($1): PASSED" | tee -a "$LOG"
  else echo "QA RESULT ($1): FAILED - ${FAILED[*]:-see log}" | tee -a "$LOG"; fi
}

mode=${1:-all}
case "$mode" in gate|known-defects|all) : > "$LOG" ;; esac
case "$mode" in
  gate)
    run_gate; rc=$?; summary gate $rc; exit $rc ;;
  known-defects)
    run_known_defects; rc=$?; summary known-defects $rc; exit $rc ;;
  all)
    run_gate; rc=$?; summary gate $rc
    [ $rc -ne 0 ] && exit $rc
    run_known_defects; kd=$?; summary "known-defects, not blocking" $kd
    exit 0 ;;
  *)
    exec "$@" ;;
esac
