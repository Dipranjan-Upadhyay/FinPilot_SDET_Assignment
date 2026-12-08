-- FinPilot finance and data-quality assertions SQL-12..SQL-26 (adds to assertions.sql SQL-01..11).
--
-- Independence: expected values are rebuilt here from the ORIGINAL seed CSVs (loaded with \copy into
-- temp tables) using the data-dictionary rules. Nothing is read from the API, the UI or app code.
-- The only app objects used are the persisted tables, plus the two views when the view itself is
-- what is being tested (SQL-14, SQL-19).
--
-- Run with qa/scripts/run-sql.sh (runs SQL-01..11 and this file), or by hand FROM THE SEED-DATA FOLDER,
-- because psql's \copy takes file names literally (it never expands variables):
--   cd db/seed/data && psql -X -v ON_ERROR_STOP=1 [-v as_of=YYYY-MM-DD] -f ../../../qa/oracle/assertions_finance.sql "$DATABASE_URL"
-- On Windows psql, options must come BEFORE the connection URL or they are silently ignored.
-- Parameter: as_of (goal-state date; default 2026-09-18 = data snapshot).
-- Tolerances: INR 0.01 for money, 0.01 percentage points for weights (SDET brief section 10).
-- Exit status: 0 when every check has 0 violations; non-zero (psql error) otherwise.
-- Side effects: none. Temp tables vanish with the session; rejected-write probes run in
-- sub-transactions that always roll back (SQL-21..25), and SQL-26 proves nothing was left behind.

\set QUIET on
\pset footer off
\if :{?as_of}
\else
  \set as_of 2026-09-18
\endif

-- ---------------------------------------------------------------- source CSVs (untouched files)
CREATE TEMP TABLE src_instruments (instrument_id text, symbol text, instrument_name text, asset_class text,
  sector text, exchange text, currency text, last_price numeric, price_as_of date, risk_band text);
CREATE TEMP TABLE src_accounts (account_id text, customer_id text, account_type text, provider text,
  opened_at date, status text, base_currency text);
CREATE TEMP TABLE src_holdings (account_id text, instrument_id text, quantity numeric, avg_cost numeric,
  snapshot_date date);
CREATE TEMP TABLE src_risk (customer_id text, risk_score int, risk_level text, assessed_at date,
  horizon_years int, liquidity_need text);
CREATE TEMP TABLE src_goals (goal_id text, customer_id text, goal_type text, goal_name text,
  target_amount numeric, current_funded_amount numeric, target_date date, priority text);
-- line_no records file order: the data dictionary keeps the FIRST occurrence of a duplicate id.
CREATE TEMP TABLE src_tx (line_no bigint GENERATED ALWAYS AS IDENTITY, transaction_id text,
  account_id text, instrument_id text, transaction_type text, trade_date date, quantity numeric,
  price numeric, amount numeric, status text);
CREATE TEMP TABLE src_customers (customer_id text, full_name text, email text, phone text, city text,
  state text, date_of_birth date, onboarded_at date, kyc_status text, segment text);

\copy src_instruments FROM 'instruments.csv' WITH (FORMAT csv, HEADER true)
\copy src_accounts FROM 'accounts.csv' WITH (FORMAT csv, HEADER true)
\copy src_holdings FROM 'holdings_snapshot.csv' WITH (FORMAT csv, HEADER true)
\copy src_risk FROM 'risk_profiles.csv' WITH (FORMAT csv, HEADER true)
\copy src_goals FROM 'goals.csv' WITH (FORMAT csv, HEADER true)
\copy src_tx (transaction_id, account_id, instrument_id, transaction_type, trade_date, quantity, price, amount, status) FROM 'transactions.csv' WITH (FORMAT csv, HEADER true, NULL '')
\copy src_customers FROM 'customers.csv' WITH (FORMAT csv, HEADER true)

-- Accepted source positions: exact duplicate rows count once (data dictionary / brief section 10).
CREATE TEMP VIEW src_positions AS
  SELECT DISTINCT h.account_id, a.customer_id, h.instrument_id, i.asset_class, h.quantity, h.avg_cost,
         i.last_price, h.snapshot_date
    FROM src_holdings h JOIN src_accounts a USING (account_id) JOIN src_instruments i USING (instrument_id);

-- Accepted source ledger: first occurrence of each id, known instrument (or none for cash events),
-- negative fee normalised to its absolute value (anomaly rule documented in the developer brief).
CREATE TEMP VIEW src_ledger AS
  SELECT t.transaction_id, t.account_id, NULLIF(t.instrument_id, '') AS instrument_id, t.transaction_type,
         t.trade_date, t.quantity, t.price, abs(t.amount) AS amount, t.status
    FROM (SELECT *, row_number() OVER (PARTITION BY transaction_id ORDER BY line_no) AS rn FROM src_tx) t
   WHERE t.rn = 1
     AND (NULLIF(t.instrument_id, '') IS NULL OR t.instrument_id IN (SELECT instrument_id FROM src_instruments));

-- Brief section 10 goal rule: overdue = target date strictly before as-of AND not fully funded.
CREATE TEMP VIEW src_goal_state AS
  SELECT goal_id, current_funded_amount / target_amount * 100 AS funded_pct,
         (target_date < DATE :'as_of' AND current_funded_amount < target_amount) AS overdue
    FROM src_goals WHERE target_amount > 0;

CREATE TEMP TABLE qa_results (id text PRIMARY KEY, description text, violations bigint);

-- ---------------------------------------------------------------- AUM and positions
INSERT INTO qa_results
SELECT 'SQL-12', 'Positions: DB holdings equal accepted source rows (account, instrument, qty, avg cost, date)',
  (SELECT count(*) FROM (
     (SELECT account_id, instrument_id, quantity, avg_cost, snapshot_date FROM src_positions
      EXCEPT SELECT account_id, instrument_id, quantity, avg_cost, snapshot_date FROM holdings_snapshot)
     UNION ALL
     (SELECT account_id, instrument_id, quantity, avg_cost, snapshot_date FROM holdings_snapshot
      EXCEPT SELECT account_id, instrument_id, quantity, avg_cost, snapshot_date FROM src_positions)) d);

INSERT INTO qa_results
SELECT 'SQL-13', 'Customer AUM and cost basis: DB (unrounded) equal source CSV within INR 0.01, every customer',
  (SELECT count(*) FROM src_customers c
     LEFT JOIN (SELECT customer_id, sum(quantity * last_price) AS aum, sum(quantity * avg_cost) AS cost
                  FROM src_positions GROUP BY 1) s USING (customer_id)
     LEFT JOIN (SELECT a.customer_id, sum(h.quantity * i.last_price) AS aum, sum(h.quantity * h.avg_cost) AS cost
                  FROM holdings_snapshot h JOIN accounts a USING (account_id) JOIN instruments i USING (instrument_id)
                 GROUP BY 1) d USING (customer_id)
    WHERE abs(coalesce(s.aum, 0) - coalesce(d.aum, 0)) > 0.01
       OR abs(coalesce(s.cost, 0) - coalesce(d.cost, 0)) > 0.01);

INSERT INTO qa_results
SELECT 'SQL-14', '[DEF-001] Customer AUM from v_portfolio_positions (sum of 2-dp rounded rows) within INR 0.01 of unrounded source AUM',
  (SELECT count(*) FROM
     (SELECT customer_id, sum(quantity * last_price) AS aum FROM src_positions GROUP BY 1) s
     JOIN (SELECT customer_id, sum(market_value) AS aum FROM v_portfolio_positions GROUP BY 1) v USING (customer_id)
    WHERE abs(s.aum - v.aum) > 0.01);

-- ---------------------------------------------------------------- allocation
INSERT INTO qa_results
SELECT 'SQL-15', 'Allocation: asset-class weights sum to 100 within 0.01 pp for every customer with AUM > 0; zero AUM gives no NaN/Infinity weight',
  (WITH cls AS (SELECT a.customer_id, i.asset_class, sum(h.quantity * i.last_price) AS mv
                  FROM holdings_snapshot h JOIN accounts a USING (account_id) JOIN instruments i USING (instrument_id)
                 GROUP BY 1, 2),
        w AS (SELECT customer_id, sum(mv) OVER (PARTITION BY customer_id) AS aum,
                     mv / NULLIF(sum(mv) OVER (PARTITION BY customer_id), 0) * 100 AS weight FROM cls)
   SELECT count(*) FROM (
     SELECT customer_id FROM w WHERE aum > 0 GROUP BY 1 HAVING abs(sum(weight) - 100) > 0.01
     UNION ALL
     SELECT customer_id FROM w WHERE weight = 'NaN'::numeric OR (aum = 0 AND weight IS NOT NULL)) x);

-- ---------------------------------------------------------------- latest risk profile
INSERT INTO qa_results
SELECT 'SQL-16', 'Risk: every customer has exactly one risk profile and it equals the latest-assessed source record',
  (WITH latest AS (SELECT DISTINCT ON (customer_id) * FROM src_risk ORDER BY customer_id, assessed_at DESC)
   SELECT count(*) FROM customers c
     LEFT JOIN latest l USING (customer_id)
     LEFT JOIN risk_profiles r USING (customer_id)
    WHERE r.customer_id IS NULL
       OR l.customer_id IS NULL
       OR (r.risk_score, r.risk_level, r.assessed_at, r.horizon_years, r.liquidity_need)
          IS DISTINCT FROM (l.risk_score, l.risk_level, l.assessed_at, l.horizon_years, l.liquidity_need));

INSERT INTO qa_results
SELECT 'SQL-17', 'Risk: no assessment dated after the data snapshot (2026-09-18) and no customer has more than one source record',
  (SELECT count(*) FROM risk_profiles WHERE assessed_at > DATE '2026-09-18')
  + (SELECT count(*) FROM (SELECT customer_id FROM src_risk GROUP BY 1 HAVING count(*) > 1) d);

-- ---------------------------------------------------------------- goals
INSERT INTO qa_results
-- Source-driven: every seeded goal must be present and unchanged. Goals created later through the app
-- are legitimate and ignored, so run on a freshly seeded DB if API tests have edited seeded goals.
SELECT 'SQL-18', 'Goals: every seeded goal is in the DB unchanged (target, funded, date, customer) and its state (funded %, overdue at :as_of) matches the brief rule',
  (SELECT count(*) FROM src_goals s LEFT JOIN goals g USING (goal_id)
    WHERE g.goal_id IS NULL
       OR (s.customer_id, s.target_amount, s.current_funded_amount, s.target_date)
          IS DISTINCT FROM (g.customer_id, g.target_amount, g.current_funded_amount, g.target_date))
  + (SELECT count(*) FROM src_goal_state s JOIN goals g USING (goal_id)
      WHERE abs(s.funded_pct - g.current_funded_amount / g.target_amount * 100) > 0.01
         OR s.overdue <> (g.target_date < DATE :'as_of' AND g.current_funded_amount < g.target_amount));

-- ---------------------------------------------------------------- transactions and cash flow
INSERT INTO qa_results
SELECT 'SQL-19', 'Cash flow: v_monthly_net_flows equals an independent aggregation of settled, non-future BUY/SELL rows (same window), per customer-month',
  (WITH ind AS (
     SELECT a.customer_id, date_trunc('month', t.trade_date)::date AS month,
            sum(t.amount) FILTER (WHERE t.transaction_type = 'BUY')  AS buy,
            sum(t.amount) FILTER (WHERE t.transaction_type = 'SELL') AS sell
       FROM transactions t JOIN accounts a USING (account_id)
      WHERE t.status = 'SETTLED' AND t.transaction_type IN ('BUY', 'SELL') AND NOT t.is_future
        AND t.trade_date >= date_trunc('month', CURRENT_DATE) - interval '11 months'
      GROUP BY 1, 2)
   SELECT count(*) FROM ind FULL JOIN v_monthly_net_flows v USING (customer_id, month)
    WHERE ind.customer_id IS NULL OR v.customer_id IS NULL
       OR abs(coalesce(ind.buy, 0) - v.buy_total) > 0.01
       OR abs(coalesce(ind.sell, 0) - v.sell_total) > 0.01
       OR abs((coalesce(ind.sell, 0) - coalesce(ind.buy, 0)) - v.net_flow) > 0.01);

INSERT INTO qa_results
SELECT 'SQL-20', 'Ledger: every accepted source transaction is stored once with the same account, type, date, status and amount; nothing extra',
  (SELECT count(*) FROM src_ledger s
     FULL JOIN (SELECT * FROM transactions WHERE import_batch_id = 'BATCH-INITIAL-SEED' OR import_batch_id IS NULL) t
          USING (transaction_id)
    WHERE s.transaction_id IS NULL OR t.transaction_id IS NULL
       OR (s.account_id, s.instrument_id, s.transaction_type, s.trade_date, s.status)
          IS DISTINCT FROM (t.account_id, t.instrument_id, t.transaction_type, t.trade_date, t.status)
       OR abs(s.amount - t.amount) > 0.01);

-- ---------------------------------------------------------------- invalid writes, isolated
-- Returns 1 if the database ACCEPTS the write (a violation), 0 if a constraint rejects it.
-- Either way the sub-transaction rolls back. Errors of any other kind are re-raised so a broken
-- probe can never pass as "rejected".
CREATE FUNCTION pg_temp.write_accepted(stmt text) RETURNS int LANGUAGE plpgsql AS $fn$
BEGIN
  EXECUTE stmt;
  RAISE EXCEPTION USING ERRCODE = 'QA001', MESSAGE = 'write accepted';
EXCEPTION
  WHEN SQLSTATE 'QA001' THEN RETURN 1;
  WHEN check_violation OR foreign_key_violation OR not_null_violation OR unique_violation THEN RETURN 0;
END $fn$;

INSERT INTO qa_results
SELECT 'SQL-21', 'Rejected write: goal with target_amount 0 (isolated, rolled back)',
  pg_temp.write_accepted($$INSERT INTO goals (goal_id, customer_id, goal_type, goal_name, target_amount, current_funded_amount, target_date, priority)
                           VALUES ('QA-REJ-G1', 'C0002', 'TRAVEL', 'QA reject probe', 0, 0, DATE '2030-01-01', 'LOW')$$);
INSERT INTO qa_results
SELECT 'SQL-22', 'Rejected write: transaction with negative quantity (isolated, rolled back)',
  pg_temp.write_accepted($$INSERT INTO transactions (transaction_id, account_id, instrument_id, transaction_type, trade_date, quantity, price, amount, status)
                           VALUES ('QA-REJ-T1', 'A00002', NULL, 'BUY', DATE '2026-08-01', -1, 100, 100, 'SETTLED')$$);
INSERT INTO qa_results
SELECT 'SQL-23', 'Rejected write: transaction with unknown type GIFT (isolated, rolled back)',
  pg_temp.write_accepted($$INSERT INTO transactions (transaction_id, account_id, instrument_id, transaction_type, trade_date, quantity, price, amount, status)
                           VALUES ('QA-REJ-T2', 'A00002', NULL, 'GIFT', DATE '2026-08-01', 1, 100, 100, 'SETTLED')$$);
INSERT INTO qa_results
SELECT 'SQL-24', 'Rejected write: transaction for an unknown account (isolated, rolled back)',
  pg_temp.write_accepted($$INSERT INTO transactions (transaction_id, account_id, instrument_id, transaction_type, trade_date, quantity, price, amount, status)
                           VALUES ('QA-REJ-T3', 'A99999', NULL, 'BUY', DATE '2026-08-01', 1, 100, 100, 'SETTLED')$$);
INSERT INTO qa_results
SELECT 'SQL-25', '[DEF-008] Rejected write: transaction amount NaN (isolated, rolled back)',
  pg_temp.write_accepted($$INSERT INTO transactions (transaction_id, account_id, instrument_id, transaction_type, trade_date, quantity, price, amount, status)
                           VALUES ('QA-REJ-T4', 'A00002', NULL, 'BUY', DATE '2026-08-01', 1, 100, 'NaN', 'SETTLED')$$);

-- ---------------------------------------------------------------- import rollback / audit
INSERT INTO qa_results
SELECT 'SQL-26', 'Rollback and audit: no probe row left behind, no ledger NaN, and every imported transaction has an import_rows audit record',
  (SELECT count(*) FROM goals WHERE goal_id LIKE 'QA-REJ-%')
  + (SELECT count(*) FROM transactions WHERE transaction_id LIKE 'QA-REJ-%')
  + (SELECT count(*) FROM transactions WHERE amount = 'NaN'::numeric)
  + (SELECT count(*) FROM transactions t
      WHERE t.import_batch_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM import_rows r WHERE r.batch_id = t.import_batch_id
                                                     AND r.transaction_id = t.transaction_id));

-- ---------------------------------------------------------------- report and exit status
\echo 'fixture: seed CSVs in db/seed/data (unmodified) | goal as-of:' :as_of
SELECT id, description, violations, CASE WHEN violations = 0 THEN 'PASS' ELSE 'FAIL' END AS result
  FROM qa_results ORDER BY id;

SELECT count(*) AS failed_checks, count(*) > 0 AS any_failed FROM qa_results WHERE violations > 0 \gset
\if :any_failed
  \echo 'RESULT: FAIL -' :failed_checks 'check(s) with violations'
  SELECT 1/0 AS assertion_failure;
\else
  \echo 'RESULT: PASS - all checks 0 violations'
\endif
