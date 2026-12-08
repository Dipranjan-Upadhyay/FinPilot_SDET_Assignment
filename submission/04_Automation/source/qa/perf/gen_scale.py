#!/usr/bin/env python3
"""Reproducible 10x transactions dataset (deterministic, no randomness).
Each of the 4,554 source rows is cloned 9x with a new unique id 'S<k><original id>'.
All other fields are unchanged, so type/status/account/instrument/amount distributions and
every deliberate anomaly (future date, negative fee, invalid instrument FK, before-open, closed
account) are preserved at exactly 9x. The source duplicate T0000026 yields 9 in-file duplicates.
Usage: gen_scale.py <transactions.csv> <out.csv> [copies=9]"""
import csv, sys
src, out = sys.argv[1], sys.argv[2]
k = int(sys.argv[3]) if len(sys.argv) > 3 else 9
print(f"[gen_scale] reading {src}")
rows = list(csv.DictReader(open(src, newline="")))
print(f"[gen_scale] {len(rows)} source rows, cloning x{k} into {out}")
with open(out, "w", newline="") as f:
    w = csv.DictWriter(f, fieldnames=rows[0].keys()); w.writeheader()
    for c in range(1, k + 1):
        for r in rows:
            w.writerow({**r, "transaction_id": f"S{c}{r['transaction_id']}"})
print(f"source={len(rows)} written={len(rows)*k}")
