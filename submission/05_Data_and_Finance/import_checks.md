# Import and ingestion checks

| Check | Input | Expected | Actual | Result |
|---|---|---|---|---|
| Seed reconciliation | transactions.csv 4,554 rows | 4,552 stored; 1 duplicate (T0000026) and 1 invalid FK (T0004551) rejected; 1 future-dated flagged | 4,552 / 1 / 1 / 1 (seed log, batch BATCH-INITIAL-SEED row_count 4554, imported 4552, rejected 1) | Pass |
| Holdings de-duplication | holdings_snapshot.csv 985 rows | 982 unique | 982 (SQL-01) | Pass |
| Batch counters vs audit rows | all batches | equal | SQL-10 = 0 violations | Pass |
| Imported rows exist in ledger | all batches | equal | SQL-11 = 0 violations | Pass |
| Scale import ×10 | 40,986 rows (9 copies of every source row) | 40,968 imported, 9 duplicate, 9 rejected, 9 future | exactly that, 5.2 s | Pass |
| Clean / duplicate / FK / future / negative fee files | API-IMP-01..05 | per row | as expected | Pass |
| Invalid field values (qty, price, type, status, date) | API-IMP-06 | row rejected, HTTP 201 | HTTP 500 | Fail (DEF-003) |
| Non-numeric amount | API-IMP-13 | row rejected | stored as NaN | Fail (DEF-008) |
| Failing file > 200 rows | API-IMP-07, F3 | no partial commit | 200 rows committed without audit | Fail (DEF-002) |
| Failed batch status | API-IMP-08 | FAILED or rows rejected | COMPLETED 0/0 | Fail (DEF-002) |
| Missing columns | API-IMP-10 | 400 | 500 | Fail (DEF-010) |
| Parallel imports | API-CON-02 | all 201 | 5/15 → 500 | Fail (DEF-007) |
| Same id in 2 parallel imports | API-CON-03 | stored once | stored once | Pass |
