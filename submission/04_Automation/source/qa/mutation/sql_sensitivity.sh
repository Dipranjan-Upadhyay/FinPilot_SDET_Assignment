#!/usr/bin/env bash
# Proves the SQL assertions can FAIL: clones the seeded database into a throwaway copy, applies one
# deliberate change per check family, runs assertions_finance.sql against the copy, then drops it.
# The real database is never modified. Needs a role that may CREATE DATABASE from the seeded DB as a
# template (no other sessions may be connected to the template while cloning).
#
# Round A (data changes):   holdings qty, goal funded, risk level, ledger amount, orphan ledger row
# Round B (logic changes):  v_monthly_net_flows without its SETTLED filter (a migration-style change),
#                           NaN instrument price, risk assessment after the data snapshot
# Usage: bash qa/mutation/sql_sensitivity.sh      (DATABASE_URL, ADMIN_DATABASE_URL from env or .env)
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
if [ -z "${DATABASE_URL:-}" ] && [ -f "$ROOT/.env" ]; then set -a; . "$ROOT/.env"; set +a; fi
ADMIN_URL="${ADMIN_DATABASE_URL:-$DATABASE_URL}"
SRC_DB="${DATABASE_URL##*/}"; SRC_DB="${SRC_DB%%\?*}"
MUT_DB="${SRC_DB}_sqlmut"
MUT_URL="${DATABASE_URL%/*}/$MUT_DB"
p() { psql -X -q -v ON_ERROR_STOP=1 "$@" </dev/null; }   # options before the URL (Windows psql)

run_round() {
  local name="$1" changes="$2"
  p -c "DROP DATABASE IF EXISTS $MUT_DB" -c "CREATE DATABASE $MUT_DB TEMPLATE $SRC_DB" "$ADMIN_URL" || return 1
  echo "==== Round $name: changes applied to throwaway copy $MUT_DB"
  echo "$changes" | sed 's/^/   /'
  p -c "$changes" "$MUT_URL" || return 1
  (cd "$ROOT/db/seed/data" && psql -X -v ON_ERROR_STOP=1 -f "$ROOT/qa/oracle/assertions_finance.sql" "$MUT_URL" </dev/null 2>&1) \
    | grep -E "^ *SQL-|RESULT" | awk -F'|' '{ gsub(/ +$/, "", $1); printf "%s |%s|%s\n", $1, $3, $4 }'
  p -c "DROP DATABASE $MUT_DB" "$ADMIN_URL"
}

run_round A "UPDATE holdings_snapshot SET quantity = quantity + 1
  WHERE (account_id, instrument_id) = (SELECT account_id, instrument_id FROM holdings_snapshot ORDER BY 1, 2 LIMIT 1);
UPDATE goals SET current_funded_amount = current_funded_amount + 1 WHERE goal_id = (SELECT min(goal_id) FROM goals);
UPDATE risk_profiles SET risk_level = CASE WHEN risk_level = 'Aggressive' THEN 'Moderate' ELSE 'Aggressive' END WHERE customer_id = 'C0003';
UPDATE transactions SET amount = amount + 5 WHERE transaction_id = (SELECT min(transaction_id) FROM transactions
  WHERE transaction_type = 'SELL' AND status = 'SETTLED' AND NOT is_future AND trade_date >= date_trunc('month', current_date) - interval '11 months');
INSERT INTO transactions (transaction_id, account_id, transaction_type, trade_date, quantity, price, amount, status, import_batch_id)
  VALUES ('QA-MUT-ORPHAN', 'A00002', 'BUY', '2026-08-01', 1, 100, 100, 'SETTLED', 'BATCH-INITIAL-SEED');"
echo "Expected: SQL-12, 13 (holdings), 16 (risk), 18 (goal), 20 (ledger x2), 26 (orphan) FAIL; SQL-14, 25 FAIL as on baseline (DEF-001, DEF-008)."
echo

run_round B "CREATE OR REPLACE VIEW v_monthly_net_flows AS SELECT a.customer_id, date_trunc('month', t.trade_date)::date AS month,
  sum(CASE WHEN t.transaction_type = 'BUY' THEN t.amount ELSE 0 END) AS buy_total,
  sum(CASE WHEN t.transaction_type = 'SELL' THEN t.amount ELSE 0 END) AS sell_total,
  sum(CASE WHEN t.transaction_type = 'SELL' THEN t.amount WHEN t.transaction_type = 'BUY' THEN -t.amount ELSE 0 END) AS net_flow
  FROM transactions t JOIN accounts a ON a.account_id = t.account_id
  WHERE t.transaction_type IN ('BUY', 'SELL') AND NOT t.is_future
    AND t.trade_date >= date_trunc('month', current_date) - interval '11 months'
  GROUP BY 1, 2;
UPDATE instruments SET last_price = 'NaN' WHERE instrument_id = (SELECT min(instrument_id) FROM holdings_snapshot);
UPDATE risk_profiles SET assessed_at = '2026-12-01' WHERE customer_id = 'C0004';"
echo "Expected: SQL-19 (view logic), SQL-15 (NaN allocation), SQL-16 and 17 (risk date) FAIL; the NaN price also propagates into AUM, so SQL-13 and 14 FAIL too."
