#!/usr/bin/env bash
# Measures one query + one API path. Usage: scale_measure.sh <label> <out.txt>
set -e; L=$1; O=$2; export PGPASSWORD=finpilot
{ echo "== $L  $(date -u +%FT%TZ)"
  echo "-- row count --"
  psql -h localhost -U finpilot -d finpilot -tAc "select 'tx_rows', count(*) from transactions"
  echo "-- cashflow view, 3 runs --"
  for i in 1 2 3; do psql -h localhost -U finpilot -d finpilot -tAc "explain (analyze, format json) select * from v_monthly_net_flows where customer_id='C0002'" | python3 -c "import sys,json;print('cashflow_view_exec_ms', json.load(sys.stdin)[0]['Execution Time'])"; done
  echo "-- ledger aggregate, 3 runs --"
  for i in 1 2 3; do psql -h localhost -U finpilot -d finpilot -tAc "explain (analyze, format json) select a.customer_id, count(*), sum(amount) from transactions t join accounts a using(account_id) where t.status='SETTLED' group by 1" | python3 -c "import sys,json;print('ledger_agg_exec_ms', json.load(sys.stdin)[0]['Execution Time'])"; done
  echo "-- logging in, then 40x GET /transactions --"
  T=$(curl -s -X POST 127.0.0.1:3001/api/v1/auth/login -H 'content-type: application/json' -d '{"email":"viewer@finpilot.test","password":"Viewer#2026"}' | python3 -c "import sys,json;print(json.load(sys.stdin)['accessToken'])")
  for i in $(seq 1 40); do curl -s -o /dev/null -w "%{time_total}\n" -H "Authorization: Bearer $T" "127.0.0.1:3001/api/v1/customers/C0002/transactions?page=1&limit=50"; done | sort -n | awk '{a[NR]=$1} END{printf "api_tx_C0002 n=%d p50_ms=%.1f p95_ms=%.1f\n", NR, a[int(NR*0.5)]*1000, a[int(NR*0.95)]*1000}'
  curl -s -H "Authorization: Bearer $T" "127.0.0.1:3001/api/v1/customers/C0002/transactions?page=1&limit=1" | python3 -c "import sys,json;d=json.load(sys.stdin);print('api_tx_C0002_total', d.get('meta',{}).get('total'))"
  echo "== $L done =="
} | tee -a "$O"
