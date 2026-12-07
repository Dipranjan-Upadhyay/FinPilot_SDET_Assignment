#!/usr/bin/env bash
# Local CI-equivalent of .github/workflows/qa.yml "gate" job (GitHub Actions not available offline).
# Exit code is non-zero on the first failing step. Usage: ci-local.sh <logfile>
set -o pipefail
cd "$(dirname "$0")/../.."; LOG=${1:-qa/reports/ci-local.log}; : > "$LOG"
P='^(?!.*\[DEF).*$'
step() { echo "### STEP: $1  ($(date -u +%T))" | tee -a "$LOG"; shift; if "$@" >> "$LOG" 2>&1; then echo "    PASS" | tee -a "$LOG"; else echo "    FAIL (exit $?)" | tee -a "$LOG"; echo "CI RESULT: FAILED" | tee -a "$LOG"; exit 1; fi; }
stop_api() {
  if command -v pkill >/dev/null 2>&1; then pkill -f "node dist/main"
  else powershell.exe -NoProfile -Command "Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id \$_.OwningProcess -Force }"; fi
  while curl -sf localhost:3001/api/v1/health >/dev/null; do sleep 0.3; done
}
restart_api() { stop_api; (cd apps/api && npx nest build) && (cd apps/api && set -a && . ../../.env && set +a && nohup node dist/main > /tmp/api-ci.log 2>&1 < /dev/null &) ; for i in $(seq 1 60); do curl -sf localhost:3001/api/v1/health && return 0; sleep 1; done; return 1; }
echo "git: $(git rev-parse --short HEAD) branch $(git branch --show-current)" | tee -a "$LOG"
step "install (frozen lockfile)" pnpm install --frozen-lockfile
step "build shared" pnpm --filter @finpilot/shared build
step "lint" pnpm lint
step "type-check" pnpm type-check
step "unit api (gate)" pnpm --fail-if-no-match --filter api exec vitest run -t "$P"
step "unit web (gate)" pnpm --fail-if-no-match --filter @finpilot/web exec vitest run -t "$P"
step "reset + migrate + seed" bash qa/scripts/reset-db.sh
step "existing api e2e" pnpm --fail-if-no-match --filter api test:e2e
step "build + start api" restart_api
step "smoke" bash -c "curl -sf localhost:3001/api/v1/health && curl -sf -X POST localhost:3001/api/v1/auth/login -H 'content-type: application/json' -d '{\"email\":\"viewer@finpilot.test\",\"password\":\"Viewer#2026\"}' >/dev/null"
step "oracle fixture" python3 qa/oracle/oracle.py fixture
step "sql assertions" bash -c "psql -d postgresql://finpilot:finpilot@localhost:5432/finpilot -tA -F, -f qa/oracle/assertions.sql | tee /tmp/sqla.csv && ! awk -F, 'NF==3 && \$3 != 0' /tmp/sqla.csv | grep -q ."
step "api black-box (gate)" bash -c "sleep 61; cd qa && npx vitest run -t '$P'"
echo "CI RESULT: PASSED" | tee -a "$LOG"
