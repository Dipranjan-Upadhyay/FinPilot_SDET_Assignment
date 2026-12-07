#!/usr/bin/env bash
# Apply one controlled mutation, rebuild + restart API, run affected suites, revert, rerun.
# Usage: run_mutation.sh <M1|M2|M3>   (disposable branch qa/mutation-disposable only)
set -uo pipefail
cd "$(dirname "$0")/../.."
M=$1; OUT=qa/reports/mutation/$M; mkdir -p $OUT
log() { echo "[mutation $(date -u +%T)] $1" | tee -a $OUT/run.log; }
[ "$(git branch --show-current)" = "qa/mutation-disposable" ] || { echo "refusing: not on mutation branch"; exit 2; }
log "starting mutant $M"
case $M in
  M1) F=apps/api/src/goals/goals.service.ts
      sed -i '0,/((funded \/ target) \* 100).toFixed(2)/s//((funded \/ target) * 100).toFixed(1)/' $F
      UNIT="src/goals"; API_T="FIN-API-08|API-GOAL-01|API-GOAL-04";;
  M2) F=apps/api/src/admin/admin.controller.ts
      sed -i "s/^@Roles('ADMIN')/\/\/ MUTANT M2: @Roles('ADMIN')/" $F
      UNIT="src/admin src/auth"; API_T="API-AUTH-08|API-AUTH-09|API-AUTH-10";;
  M3) F=apps/api/src/database/anomaly-rules.ts
      sed -i 's/^  seenTxIds.add(raw.transaction_id);/  \/\/ MUTANT M3: seenTxIds.add(raw.transaction_id);/' $F
      UNIT="src/database src/admin"; API_T="API-IMP-01|API-IMP-02|API-IMP-03";;
esac
log "diff written to $OUT/mutation.diff"
git diff > $OUT/mutation.diff
# pkill is missing in Git Bash on Windows; fall back to killing whatever listens on :3001.
# Waiting for the old server to go down matters: otherwise the health check below passes
# against the stale process and the API suite silently tests unmutated code.
stop_api() {
  if command -v pkill >/dev/null 2>&1; then pkill -f "node dist/main"
  else powershell.exe -NoProfile -Command "Get-NetTCPConnection -LocalPort 3001 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id \$_.OwningProcess -Force }"; fi
  while curl -sf localhost:3001/api/v1/health >/dev/null; do sleep 0.3; done
}
restart_api() { log "restarting api"; stop_api; log "old api stopped, rebuilding"; (cd apps/api && npx nest build >/dev/null 2>&1); (cd apps/api && set -a && . ../../.env && set +a && nohup node dist/main >> /tmp/api-mut.log 2>&1 < /dev/null &); until curl -sf localhost:3001/api/v1/health >/dev/null; do sleep 0.3; done; log "api is up"; }
suite() { # $1 = label
  log "[$1] running unit suite ($UNIT)"
  (cd apps/api && npx vitest run $UNIT --reporter=json --outputFile=../../$OUT/unit-$1.json >/dev/null 2>&1)
  log "[$1] resetting db, waiting out the rate-limit window"
  bash qa/scripts/reset-db.sh >/dev/null 2>&1; sleep 61
  log "[$1] running api suite (tests matching: $API_T)"
  (cd qa && npx vitest run -t "$API_T" --reporter=json --outputFile=reports/mutation/$M/api-$1.json >/dev/null 2>&1)
  for f in $OUT/unit-$1.json $OUT/api-$1.json; do python3 -c "
import json,sys;d=json.load(open('$f'))
fails=[a['title'] for r in d['testResults'] for a in r['assertionResults'] if a['status']=='failed']
print('  $1', '$f'.split('/')[-1].split('-')[0], 'run',d['numTotalTests']-d['numPendingTests'],'failed',len(fails)); [print('     x',t[:90]) for t in fails]"; done; }
log "== $M mutated ($F)"; restart_api; suite mutated
git checkout -- $F; log "== $M reverted"; restart_api; suite reverted
log "mutant $M done - results in $OUT"
