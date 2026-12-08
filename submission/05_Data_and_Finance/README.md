# 05 — Data and finance

| File | Purpose |
|---|---|
| `oracle.py` | Independent calculator: Python `Decimal`, reads only the seed CSVs, imports nothing from FinPilot. `python3 oracle.py fixture` (brief fixture, as of 2026-06-30) or `python3 oracle.py customers <csv_dir> <as_of>` (all customers) |
| `oracle_fixture_output.json` | Fixture results incl. edge cases (zero AUM, duplicate position, invalid target, boundaries, high precision) |
| `reconcile_api.py` | Oracle vs live API for all 120 customers (portfolio totals, account MV, goal funded % and overdue) with throttle back-off |
| `reconcile_asof_serverdate.json` | Raw result: 1,001 comparisons, 103 discrepancies = 96 rounding (DEF-001) + 7 zero-AUM `null` P&L % (OBS-04, not a defect) |
| `reconciliation_two_customers.md` | Source CSV → SQL → API → UI for C0002 and C0020 (19 metrics) |
| `assertions.sql` | 11 SQL data-integrity assertions (each returns violations, expected 0) |
| `sql_assertions_result.txt` | Result on the seeded DB: 11/11 pass |
| `assertions_finance.sql` | SQL-12..26: loads the **unmodified seed CSVs** with `\copy` and rebuilds expected values in SQL from the data-dictionary rules (positions, customer AUM and cost, view rounding drift, allocation, latest risk profile, goal state, cash-flow view, full ledger), plus 5 invalid writes in sub-transactions that always roll back, and a rollback/audit-orphan check. Exits non-zero on any violation |
| `run-sql.sh` | Runs SQL-01..26 with the correct option order and working folder; `--gate` reports `[DEF-xxx]` checks without gating |
| `sql_assertions_SQL01-26_result.txt` | Fresh seed, Windows, 8 Dec: 24 pass; **SQL-14 fails for 19 customers (DEF-001)** and **SQL-25 fails: the database accepts amount = NaN (DEF-008)** |
| `sql_sensitivity.sh`, `sql_sensitivity_result.txt` | Proves the checks can fail: a throwaway DB copy with targeted changes (holdings, goal, risk, ledger, orphan row; then a view without its SETTLED filter, a NaN price, a future risk date) |
| `import_checks.md` | Import and ingestion checks: seed reconciliation counts, scale import counts, failure-mode imports |

## Reproduce
```bash
python3 oracle.py fixture          # on Windows: python (python3 is the Microsoft Store stub)
python3 oracle.py customers ../repo/db/seed/data 2026-06-30 > customers.json
psql -f assertions.sql postgresql://finpilot:finpilot@localhost:5432/finpilot   # options BEFORE the URL (Windows psql)
bash qa/scripts/run-sql.sh   # run from the repo root (it finds db/seed/data itself): SQL-01..26, exit 1 on any violation
python3 reconcile_api.py <csv_dir> http://localhost:3001/api/v1 <token_file> $(date -u +%F) out.json
```

## Assumptions and requirement gaps
* Duplicate holdings rows are exact copies and are counted once. The duplicate transaction keeps its first occurrence. A transaction with an unknown instrument is excluded.
* Overdue = target date strictly before as-of and funded < target. The API's as-of is the server clock, so goal comparisons use the run date (2026-12-05). The fixture uses 2026-06-30.
* Cash flow = SETTLED BUY/SELL, `trade_date <= 2026-09-18`, absolute amount; "last 12 months" assumed to end at the data snapshot (DEF-006 documents the API's wall-clock window).
* Trades on CLOSED accounts are included in cash flow, as the API does (OBS-05).
* The fixture is **standalone-only**: no seeded customer has the same positions; its rules are also checked on seeded data (FIN-API-*).
