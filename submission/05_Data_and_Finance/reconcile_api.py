#!/usr/bin/env python3
"""Compare independent oracle (CSV only) vs live API for every customer.
Usage: reconcile_api.py <csv_dir> <api_base> <token_file> <as_of> <out_json>"""
import json, sys, urllib.request, subprocess
from decimal import Decimal as D
csv_dir, base, tokf, as_of, out = sys.argv[1:6]
tok = open(tokf).read().strip()
orc = json.loads(subprocess.check_output([sys.executable, "oracle.py", "customers", csv_dir, as_of]))
import time, urllib.error
def get(p):
    r = urllib.request.Request(f"{base}/{p}", headers={"Authorization": f"Bearer {tok}"})
    for _ in range(5):
        try:
            return json.load(urllib.request.urlopen(r))
        except urllib.error.HTTPError as e:
            if e.code != 429: raise
            time.sleep(int(e.headers.get("Retry-After", 30)) + 1)   # API throttles at 100 req/min
    raise RuntimeError("still throttled")
TOL, TOLP = D("0.01"), D("0.01")
diffs, n = [], 0
def chk(cust, metric, exp, act, tol):
    global n; n += 1
    if act is None or abs(D(str(exp)) - D(str(act))) > tol:
        diffs.append(dict(customer=cust, metric=metric, oracle=str(exp), api=act))
for c, o in orc.items():
    p = get(f"customers/{c}/portfolio")
    P = o["portfolio"]
    chk(c, "totalAum", P["total_mv"], p["totalAum"], TOL)
    chk(c, "totalCostBasis", P["total_cost"], p["totalCostBasis"], TOL)
    chk(c, "totalUnrealisedPnl", P["total_pnl"], p["totalUnrealisedPnl"], TOL)
    chk(c, "totalUnrealisedPnlPct", P["total_pnl_pct"], p["totalUnrealisedPnlPct"], TOLP)
    for a in p["accounts"]:
        e = P["accounts"].get(a["accountId"], {"mv": 0})
        chk(c, f"acct {a['accountId']} MV", e["mv"], a["totalMarketValue"], TOL)
    gs = {g["goalId"]: g for g in get(f"customers/{c}/goals")}
    for gid, e in o["goals"].items():
        g = gs.get(gid)
        if g is None: diffs.append(dict(customer=c, metric=f"goal {gid} missing", oracle="present", api=None)); continue
        chk(c, f"goal {gid} fundedPct", e["funded_pct"], g["fundedPct"], TOLP)
        n += 1
        if bool(g["isOverdue"]) != e["overdue"]:
            diffs.append(dict(customer=c, metric=f"goal {gid} isOverdue", oracle=e["overdue"], api=g["isOverdue"], target_date=g["targetDate"]))
json.dump(dict(as_of=as_of, customers=len(orc), comparisons=n, discrepancies=diffs), open(out, "w"), indent=1)
print(f"customers={len(orc)} comparisons={n} discrepancies={len(diffs)}")
for d in diffs[:15]: print(d)
