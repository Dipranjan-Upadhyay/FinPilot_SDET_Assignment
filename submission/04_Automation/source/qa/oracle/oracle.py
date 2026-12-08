#!/usr/bin/env python3
"""Independent FinPilot finance oracle.

Imports NOTHING from FinPilot. Inputs are the seed CSVs only (never API/UI output).
Rules: SDET brief section 10 + data_dictionary.csv. Decimal arithmetic, unrounded
comparison. Usage:
    python3 oracle.py fixture                 # brief's standalone fixture (as of 2026-06-30)
    python3 oracle.py customers <csv_dir> <as_of>  # all customers -> JSON on stdout
"""
import csv, json, sys, collections
from datetime import date
from decimal import Decimal as D, getcontext

getcontext().prec = 40
ZERO = D(0)


def log(msg):
    """Progress line to stderr - stdout carries only the JSON result."""
    print(f"[oracle] {msg}", file=sys.stderr)


def pct(n, d):
    """n/d*100, zero-safe (never NaN/Infinity)."""
    return (n / d * 100) if d > 0 else ZERO


def portfolio(positions):
    """positions: list of dict(account, cls, qty, avg_cost, price). Distinct positions only."""
    seen, accts, classes = set(), collections.defaultdict(lambda: [ZERO, ZERO]), collections.defaultdict(lambda: ZERO)
    tot_mv = tot_cost = ZERO
    for p in positions:
        key = (p["account"], p["id"])
        if key in seen:      # duplicate position: counted once
            continue
        seen.add(key)
        mv, cost = p["qty"] * p["price"], p["qty"] * p["avg_cost"]
        accts[p["account"]][0] += mv
        accts[p["account"]][1] += cost
        classes[p["cls"]] += mv
        tot_mv += mv
        tot_cost += cost
    return {
        "total_mv": tot_mv, "total_cost": tot_cost, "total_pnl": tot_mv - tot_cost,
        "total_pnl_pct": pct(tot_mv - tot_cost, tot_cost),
        "accounts": {a: {"mv": v[0], "cost": v[1], "pnl": v[0] - v[1]} for a, v in accts.items()},
        "allocation_pct": {c: pct(v, tot_mv) for c, v in classes.items()},
    }


def goal(target, funded, target_date, as_of):
    if target <= 0 or funded < 0:
        return {"valid": False}
    return {"valid": True, "funded_pct": funded / target * 100,
            "overdue": target_date < as_of and funded < target}


def aggregate_goal_pct(goals):
    t = sum((g[0] for g in goals), ZERO)
    f = sum((g[1] for g in goals), ZERO)
    return pct(f, t)          # ratio of sums, NOT mean of ratios


def fixture():
    pos = [dict(id="H1", account="A1", cls="Equity", qty=D(10), avg_cost=D(100), price=D(120)),
           dict(id="H2", account="A1", cls="Debt", qty=D(20), avg_cost=D(50), price=D(45)),
           dict(id="H3", account="A2", cls="Equity", qty=D(5), avg_cost=D(200), price=D(220)),
           dict(id="H4", account="A2", cls="Cash", qty=D(100), avg_cost=D(1), price=D(1))]
    as_of = date(2026, 6, 30)
    goals = {"Education": (D(100000), D(25000), date(2026, 6, 29)),
             "Retirement": (D(400000), D(300000), date(2035, 1, 1)),
             "Emergency": (D(50000), D(60000), date(2026, 6, 30))}
    out = {"as_of": str(as_of), "portfolio": portfolio(pos),
           "goals": {k: goal(*v, as_of) for k, v in goals.items()},
           "goal_aggregate_ratio_of_sums_pct": aggregate_goal_pct([(v[0], v[1]) for v in goals.values()]),
           "goal_mean_of_ratios_pct_WRONG_METHOD": sum((v[1] / v[0] * 100 for v in goals.values()), ZERO) / 3}
    # edge cases required by brief
    out["edge"] = {
        "zero_aum_allocation": portfolio([]),
        "duplicate_position_counted_once": portfolio(pos + [pos[0]])["total_mv"],
        "invalid_target_zero": goal(D(0), D(10), date(2030, 1, 1), as_of),
        "invalid_target_negative": goal(D(-5), D(10), date(2030, 1, 1), as_of),
        "negative_funded": goal(D(100), D(-1), date(2030, 1, 1), as_of),
        "overdue_equal_date_unfunded": goal(D(100), D(10), as_of, as_of),
        "overdue_day_before_unfunded": goal(D(100), D(10), date(2026, 6, 29), as_of),
        "overdue_day_before_fully_funded": goal(D(100), D(100), date(2026, 6, 29), as_of),
        "high_precision_mv": D("123456789.123456789") * D("0.000000123"),
    }
    return out


def load(csv_dir, as_of):
    log(f"loading seed CSVs from {csv_dir} (as_of={as_of})")
    rd = lambda f: list(csv.DictReader(open(f"{csv_dir}/{f}.csv", newline="")))
    inst = {r["instrument_id"]: r for r in rd("instruments")}
    acct = {r["account_id"]: r for r in rd("accounts")}
    log(f"{len(inst)} instruments, {len(acct)} accounts")
    by_cust = collections.defaultdict(list)
    for h in rd("holdings_snapshot"):
        i = inst[h["instrument_id"]]
        by_cust[acct[h["account_id"]]["customer_id"]].append(dict(
            id=h["instrument_id"], account=h["account_id"], cls=i["asset_class"],
            qty=D(h["quantity"]), avg_cost=D(h["avg_cost"]), price=D(i["last_price"])))
    goals = collections.defaultdict(list)
    for g in rd("goals"):
        goals[g["customer_id"]].append(dict(
            id=g["goal_id"], target=D(g["target_amount"]), funded=D(g["current_funded_amount"]),
            date=date.fromisoformat(g["target_date"])))
    # Cash flow: settled BUY/SELL, trade_date <= snapshot ref (2026-09-18), valid instrument FK,
    # first occurrence of a duplicated transaction_id kept. SELL = +amount, BUY = -amount.
    snap_ref = "2026-09-18"
    flows, seen = collections.defaultdict(lambda: collections.defaultdict(lambda: [ZERO, ZERO])), set()
    for t in rd("transactions"):
        if t["transaction_id"] in seen:
            continue
        seen.add(t["transaction_id"])
        if t["instrument_id"] and t["instrument_id"] not in inst:
            continue
        if t["status"] != "SETTLED" or t["transaction_type"] not in ("BUY", "SELL") or t["trade_date"] > snap_ref:
            continue
        cell = flows[acct[t["account_id"]]["customer_id"]][t["trade_date"][:7]]
        cell[0 if t["transaction_type"] == "BUY" else 1] += abs(D(t["amount"]))
    customer_ids = sorted({r["customer_id"] for r in rd("customers")})
    log(f"computing portfolio, goals and cash flow for {len(customer_ids)} customers")
    res = {}
    for c in customer_ids:
        p = portfolio(by_cust.get(c, []))
        res[c] = {"portfolio": p,
                  "goals": {g["id"]: goal(g["target"], g["funded"], g["date"], as_of) for g in goals.get(c, [])},
                  "goal_aggregate_pct": aggregate_goal_pct([(g["target"], g["funded"]) for g in goals.get(c, [])]),
                  "cashflow": {m: {"buy": v[0], "sell": v[1], "net": v[1] - v[0]} for m, v in sorted(flows[c].items())}}
    log(f"done - {len(res)} customers computed")
    return res


def enc(o):
    if isinstance(o, D): return str(o)
    if isinstance(o, date): return o.isoformat()
    raise TypeError(type(o))


if __name__ == "__main__":
    if sys.argv[1] == "fixture":
        print(json.dumps(fixture(), default=enc, indent=1))
    else:
        print(json.dumps(load(sys.argv[2], date.fromisoformat(sys.argv[3])), default=enc))
