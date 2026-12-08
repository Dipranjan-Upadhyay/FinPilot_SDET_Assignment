#!/usr/bin/env bash
# EXPLAIN (ANALYZE, BUFFERS) for three representative read paths, using the same SQL the API issues:
#   Q1 portfolio read      apps/api/src/portfolio/portfolio.service.ts   (v_portfolio_positions, one customer)
#   Q2 customer list/AUM   apps/api/src/customers/customers.service.ts   (AUM aggregate over the whole view, sort by AUM)
#   Q3 transactions page   apps/api/src/transactions/transactions.service.ts (count + first page, one customer)
# Read-only. Runs ANALYZE first so plans do not depend on autovacuum timing, then 1 warm-up and 3 measured
# runs per query. Raw plans go to the output file; the analysis lives in 06_Performance_and_Resilience.
#
# Usage: bash qa/perf/explain_plans.sh [output_file]       (DATABASE_URL from the environment or .env)
set -euo pipefail
cd "$(dirname "$0")/../.."
if [ -z "${DATABASE_URL:-}" ] && [ -f .env ]; then set -a; . ./.env; set +a; fi
OUT="${1:-qa/reports/explain_plans.txt}"
mkdir -p "$(dirname "$OUT")"
CUSTOMER="${QA_EXPLAIN_CUSTOMER:-C0020}"   # 3 accounts, 21 positions, 6 asset classes (largest seeded portfolio used in REC-02)

# psql options must precede the URL (Windows psql ignores options after the first non-option argument).
q() { psql -X -q -v ON_ERROR_STOP=1 -c "$1" "$DATABASE_URL" </dev/null; }

Q1="SELECT account_id, customer_id, account_type, provider, account_status, base_currency, instrument_id, symbol,
       instrument_name, asset_class, sector, risk_band, last_price, price_as_of, quantity, avg_cost, snapshot_date,
       market_value, cost_basis, unrealised_pnl, unrealised_pnl_pct
  FROM v_portfolio_positions WHERE customer_id = '$CUSTOMER' ORDER BY account_id ASC, market_value DESC"

Q2="SELECT c.customer_id, c.full_name, c.email, c.segment, c.kyc_status,
       coalesce(acc.sub_account_count, 0) AS account_count, coalesce(p.sub_aum, 0) AS aum, rp.risk_level
  FROM customers c
  LEFT JOIN (SELECT customer_id AS sub_customer_id, round(coalesce(sum(market_value), 0), 2) AS sub_aum
               FROM v_portfolio_positions GROUP BY customer_id) p ON c.customer_id = p.sub_customer_id
  LEFT JOIN (SELECT customer_id, count(*)::int AS sub_account_count FROM accounts GROUP BY customer_id) acc
         ON c.customer_id = acc.customer_id
  LEFT JOIN risk_profiles rp ON c.customer_id = rp.customer_id
 ORDER BY coalesce(p.sub_aum, 0) DESC, c.customer_id ASC LIMIT 20 OFFSET 0"

Q3="SELECT t.transaction_id, t.account_id, a.account_type, t.instrument_id, i.symbol, t.transaction_type, t.trade_date,
       t.quantity, t.price, t.amount, t.status, t.is_future
  FROM transactions t JOIN accounts a ON t.account_id = a.account_id
  LEFT JOIN instruments i ON t.instrument_id = i.instrument_id
 WHERE a.customer_id = '$CUSTOMER'
 ORDER BY t.trade_date DESC, t.transaction_id DESC LIMIT 100 OFFSET 0"

{
  echo "# explain_plans.sh  $(date -u +%FT%TZ)  customer=$CUSTOMER"
  q "SELECT version()" | sed -n 3p
  q "SELECT (SELECT count(*) FROM customers) AS customers, (SELECT count(*) FROM accounts) AS accounts,
            (SELECT count(*) FROM holdings_snapshot) AS holdings, (SELECT count(*) FROM transactions) AS transactions"
  q "ANALYZE"
  # One psql session per query, like a pooled API connection: the warm-up statement also warms the
  # catalog cache, so measured planning time is not inflated by a cold connection (a first statement on
  # a new connection plans in ~4-8 ms here vs ~0.2-0.5 ms warm).
  for name in Q1 Q2 Q3; do
    sql="${!name}"
    echo; echo "================ $name ================"; echo "$sql"
    {
      echo "SELECT count(*) AS warmup_rows FROM ($sql) w;"   # warm-up (shared buffers + catalog cache)
      for run in 1 2 3; do echo "\\echo '---- $name run $run'"; echo "EXPLAIN (ANALYZE, BUFFERS, SETTINGS) $sql;"; done
    } | psql -X -q -v ON_ERROR_STOP=1 -f - "$DATABASE_URL"
  done
} > "$OUT"
echo "wrote $OUT"
grep -E "^(=|---- )|Execution Time|Planning Time" "$OUT"
