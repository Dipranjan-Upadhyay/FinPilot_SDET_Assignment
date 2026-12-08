# 06 — Performance and resilience

Local disposable deployment only (2 vCPU / 8 GB sandbox, PostgreSQL 16 native, API `node dist/main`). No SLA claims.

| Item | File |
|---|---|
| Load tool (steady / ramp / burst, raw samples + summary JSON) | `scripts/load.mjs` |
| Resource sampler (CPU / RSS of API and PostgreSQL every 2 s) | `scripts/resources.sh` |
| DB-side capacity (pgbench custom scripts) | `scripts/pg_portfolio.sql`, `scripts/pg_tx.sql`, `results/perf-pgbench-baseline.txt` |
| Scale ×10 generator (deterministic) and measurement | `scripts/gen_scale.py`, `scripts/scale_measure.sh`, `results/perf-scale.txt` |
| Raw results | `results/perf-steady-*.json`, `results/perf-ramp-*.json.gz` (gzip), `results/perf-burst-*.json`, `results/*resources.csv` |
| Plots | `plots/latency_stability.png`, `plots/ramp_status.png` |
| Query plans (P5): EXPLAIN (ANALYZE, BUFFERS) of the portfolio, customer-list and transactions queries at 1× and 10× ledger, with written analysis | `scripts/explain_plans.sh`, `results/explain_plans_baseline.txt`, `results/explain_plans_scale10x.txt`, `EXPLAIN_analysis.md` |
| Fault injection | `faults/F1_api_down.txt`, `faults/F2_db_restart.txt`, `faults/F3_import_retry.txt`, `faults/DEF016_jwt_fallback_secret.txt` |
| Concurrency | `concurrency/INV_goal_concurrency_status.txt`, `concurrency/INV_parallel_import_race.txt`, `concurrency/PERF_burst300_curl_ipv4.txt` |

## Workload definition (set before execution)
* **Mix:** customers list (random page), portfolio, goals, transactions (page 1, limit 50), search "Mumbai", uniformly random over 120 customers.
* **Warm-up:** one login plus the first 5 s of each run are not treated separately (the sample is small; p99 is reported only for n ≥ 90).
* **P1:** 1 VU at 1.5 req/s for 60 s and 180 s (below the 100/min per-route throttle). Threshold: p95 < 200 ms, 0 errors.
* **P2:** closed-loop 5 → 10 → 20 VUs, 20 s each. Threshold: 0 × 5xx; recovery after the throttle window. The API throttle (100/min per IP per route) dominates, so DB capacity was measured separately with pgbench at 5/10/20 clients.
* **P3:** 10 parallel goal creates; 5 rounds × 3 parallel imports; same transaction id in 2 parallel imports.
* **P4:** 9 extra copies of all 4,554 transactions (45,520 total) imported through the API; same query and API path measured before and after; 3-min steady run comparing early and late latency and memory; database reset afterwards (`tx_rows_after_reset = 4552`).
* **Repetitions:** SQL timings ×3; API path n = 40 per size; stability 270 samples.

## Results
| Exp | Result | Threshold |
|---|---|---|
| P1 | 90/90 OK, p50 6.8 / p95 10.7 / p99 17.8 ms (60 s); 270/270 OK, early p95 9.9 / late 9.0 ms (180 s) | Met |
| P2 | 400 OK then 131,524 × 429; 0 × 5xx; recovery 60.1 s. pgbench portfolio 5,842 / 6,344 / 7,103 tps (avg 0.9 / 1.6 / 2.8 ms) | Met |
| P3 | Goals 5/10 → 500 (DEF-004); imports 5/15 → 500 (DEF-007); same-id race persisted once (correct) | **Not met** |
| P4 | Import 40,986 rows in 5.2 s, counts exact; tx API p95 5.5 → 7.8 ms; ledger aggregate 1.7 → ~21 ms; RSS 181 → 185 MB over 3 min | Met |
| P5 | EXPLAIN (ANALYZE, BUFFERS), warm session, 3 runs: all three queries ≤ 1.3 ms with shared-buffer hits only. At 10× ledger the transactions page switches from `idx_tx_account_date` to a seq scan of 45,520 rows (0.14 → 4.7 ms): its cost follows total ledger size, not the customer's rows. Measured on Windows 11 / PostgreSQL 16.16 | Analysis (no threshold) |
| F1 | API killed: proxy 502 `{"message":"test"}` (DEF-014); restart healthy in 1.1 s | Partly met |
| F2 | PostgreSQL stop: **API process exited** (57P01 unhandled) — manual restart needed (DEF-017) | **Not met** |
| F3 | Failed import commits 200 unaudited rows; retry counts them as duplicates (DEF-002) | **Not met** |

## Resource limitations
`ps` %CPU is a lifetime average, so per-interval CPU is understated; RSS values are reliable. Single-client load cannot exceed the throttle, so API capacity beyond 400 req/min per IP is untested. The request log grew to 157 MB during the ramp test (raw log not included; sampled excerpt only).
