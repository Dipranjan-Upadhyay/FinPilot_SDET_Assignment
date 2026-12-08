# Query plan analysis — EXPLAIN (ANALYZE, BUFFERS)

Brief §9, "Query performance". Raw plans: `explain_plans_baseline.txt` (seeded data) and `explain_plans_scale10x.txt` (10× transactions). Script: `qa/perf/explain_plans.sh`.

## Environment and method

| Item | Value |
|---|---|
| Machine | Windows 11 (build 26300), Intel i5-12450H (8 cores / 12 threads), 15.7 GB RAM, time zone India Standard Time |
| Database | PostgreSQL 16.16 (Windows build), disposable instance on port 55432, default planner settings |
| Data | Baseline: seed from `db/seed/data` (120 customers, 167 accounts, 982 holdings, 4,552 transactions). Scale: the same plus 9 copies of every transaction under new IDs (45,520 rows), loaded straight into a throwaway database copy (not through the API) and dropped afterwards |
| Queries | The SQL the API issues, copied from the services: Q1 portfolio read (`portfolio.service.ts`), Q2 customer list sorted by AUM (`customers.service.ts`), Q3 transactions page 1 (`transactions.service.ts`). Customer C0020 (3 accounts, 21 positions) |
| Procedure | `ANALYZE`, then one psql session per query (warm-up statement, then 3 × `EXPLAIN (ANALYZE, BUFFERS, SETTINGS)`) |

**Correction applied during measurement.** The first version ran each EXPLAIN on a new connection. Planning then took 4–8 ms, and `Planning: Buffers: shared hit=270–372` showed cold catalog-cache lookups. The API uses a pooled connection, so that number is misleading. With a warm session, planning takes 0.19–0.61 ms. Only warm-session figures are reported below.

## Results (3 runs each, ms)

| Query | Data | Planning | Execution | Rows returned | Buffers (execution) | Access path |
|---|---|---|---|---|---|---|
| Q1 portfolio read | baseline | 0.19–0.29 | 0.19–0.21 | 21 | 60 shared hit, 0 read | Seq scan holdings (982 rows) ⋈ hash accounts (filter customer) ⋈ index scan `instruments_pkey` ×21 |
| Q1 | 10× tx | 0.19–0.32 | 0.18–0.22 | 21 | same | unchanged (does not read transactions) |
| Q2 customer list, sort by AUM | baseline | 0.37–0.61 | 0.95–1.01 | 20 | 28 shared hit | Aggregates the **whole** `v_portfolio_positions` (982 rows → 113 customers), 3 hash left joins, top-N heapsort |
| Q2 | 10× tx | 0.38–0.61 | 0.94–1.01 | 20 | same | unchanged |
| Q3 transactions page | baseline | 0.20–0.35 | 0.14–0.15 | 83 | ~35 shared hit | Nested loop: 3 accounts × index scan `idx_tx_account_date` (≈28 rows each), quicksort 83 rows |
| Q3 | 10× tx | 0.23–0.38 | 4.72–5.03 | 100 | all hit | **Seq scan of all 45,520 transactions** ⋈ hash accounts, top-N heapsort of 830 rows |

Every buffer was a shared-buffer hit (no disk reads), because the whole dataset fits in memory. Row estimates were close to actual values (Q1 18 vs 21, Q3 82 vs 83 and 818 vs 830), so the statistics are adequate.

## Interpretation

1. **No bottleneck at baseline size.** Every query runs in about 1 ms or less, and planning costs about as much as execution. That fits the API's P1 p50 of 6.8 ms: the database is a small part of request latency at this size.
2. **Q3's cost follows total ledger size, not the customer's own rows.** At 10× transactions the planner drops `idx_tx_account_date` for a sequential scan: about 818 random index fetches cost more than one sequential pass under the default `random_page_cost = 4`. Execution rises about 33× (0.14 → 4.7 ms) while the customer's rows rise only 10×. This is a measured scaling effect, not yet a bottleneck. It agrees with P4 (transactions API p95 5.5 → 7.8 ms). Ways to check it, not yet tested: a composite or covering index that serves `customer → account → trade_date` ordering, or `random_page_cost ≈ 1.1` on SSD storage. Re-measure at 100× before deciding.
3. **Q2 aggregates every position to show 20 customers.** Its cost grows with the total holdings count, not with page size. Holdings are a snapshot (982 rows), so this is cheap today. With more customers or snapshot history, it is the first query to watch.
4. **Indexes that went unused at this size.** `idx_holdings_account` and `idx_accounts_customer` were not used: their tables fit in 9 and 3 pages, so sequential scans are cheaper. This is the planner choosing correctly, not a defect.
5. **Financial note (related to DEF-001).** The view computes `ROUND(h.quantity * i.last_price, 2)` per row (Q1 sort key). Q2's `sum(market_value)` and the portfolio service both add up these already-rounded values. Assertion SQL-14 shows that this round-then-sum happens inside the database view itself.
