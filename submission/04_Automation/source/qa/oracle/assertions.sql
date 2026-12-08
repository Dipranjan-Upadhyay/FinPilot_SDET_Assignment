-- FinPilot data-integrity assertions. Each row: id | description | violations (expected 0).
-- Run: psql "$DATABASE_URL" -f assertions.sql
\pset footer off
WITH ref AS (SELECT DATE '2026-09-18' AS snapshot_ref)
SELECT 'SQL-01' AS id, 'Holdings: one row per (account, instrument, snapshot) — duplicates removed' AS description,
       (SELECT count(*) FROM (SELECT account_id, instrument_id, snapshot_date FROM holdings_snapshot
                              GROUP BY 1,2,3 HAVING count(*) > 1) d) AS violations
UNION ALL
SELECT 'SQL-02', 'Holdings reference existing account and instrument',
       (SELECT count(*) FROM holdings_snapshot h
         LEFT JOIN accounts a USING (account_id) LEFT JOIN instruments i USING (instrument_id)
        WHERE a.account_id IS NULL OR i.instrument_id IS NULL)
UNION ALL
SELECT 'SQL-03', 'All holdings share one snapshot date and price date (consistent snapshot)',
       (SELECT count(DISTINCT h.snapshot_date) + count(DISTINCT i.price_as_of) - 2
          FROM holdings_snapshot h JOIN instruments i USING (instrument_id))
UNION ALL
SELECT 'SQL-04', 'is_future flag equals (trade_date > snapshot reference date)',
       (SELECT count(*) FROM transactions, ref WHERE is_future <> (trade_date > snapshot_ref))
UNION ALL
SELECT 'SQL-05', 'Transactions before account open are flagged',
       (SELECT count(*) FROM transactions t JOIN accounts a USING (account_id)
         WHERE (t.trade_date < a.opened_at) <> t.before_open_flag)
UNION ALL
SELECT 'SQL-06', 'Transactions on CLOSED accounts are flagged',
       (SELECT count(*) FROM transactions t JOIN accounts a USING (account_id)
         WHERE (a.status = 'CLOSED') <> t.on_closed_flag)
UNION ALL
SELECT 'SQL-07', 'Cash-event sign convention: no negative amounts stored',
       (SELECT count(*) FROM transactions WHERE amount < 0)
UNION ALL
SELECT 'SQL-08', 'BUY/SELL amount = quantity x price (within INR 0.01)',
       (SELECT count(*) FROM transactions WHERE transaction_type IN ('BUY','SELL')
           AND abs(amount - quantity * price) > 0.01)
UNION ALL
SELECT 'SQL-09', 'Goals: target > 0 and funded >= 0',
       (SELECT count(*) FROM goals WHERE target_amount <= 0 OR current_funded_amount < 0)
UNION ALL
SELECT 'SQL-10', 'Import batch counters equal import_rows outcome counts',
       (SELECT count(*) FROM import_batches b
         WHERE b.row_count <> (SELECT count(*) FROM import_rows r WHERE r.batch_id = b.batch_id)
            OR b.duplicate_count <> (SELECT count(*) FROM import_rows r WHERE r.batch_id = b.batch_id AND outcome = 'duplicate')
            OR b.future_dated_count <> (SELECT count(*) FROM import_rows r WHERE r.batch_id = b.batch_id AND outcome = 'future_dated'))
UNION ALL
SELECT 'SQL-11', 'Every imported/future row in import_rows exists in transactions',
       (SELECT count(*) FROM import_rows r LEFT JOIN transactions t USING (transaction_id)
         WHERE r.outcome IN ('imported','future_dated') AND t.transaction_id IS NULL)
ORDER BY 1;

-- Info: per-customer unrounded AUM (compared against the CSV oracle by reconcile_sql.py)
-- SELECT a.customer_id, sum(h.quantity * i.last_price) FROM holdings_snapshot h JOIN accounts a USING(account_id) JOIN instruments i USING(instrument_id) GROUP BY 1;
