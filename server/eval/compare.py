#!/usr/bin/env python3
"""Compare eval results (baseline vs candidate) and enforce a budget.

Input: JSONL files, one object per trial:
  {"case_id": str, "trial": int, "tags": [str], "pass": true|false|null,
   "error": str|null, "latency_ms": float|null, "cost_usd": float|null,
   "session_id": str|null, ...}
A line {"_meta": {"incomplete": true, ...}} marks a run stopped early.

Exit codes: 0 all budgets pass, 1 a budget breached or unverifiable,
2 invalid input or harness failure. Python >= 3.8, stdlib only.
"""
import argparse
import json
import math
import sys
from collections import defaultdict

HARNESS_ERROR_RATE = 0.20
MIN_P95_SAMPLES = 20
MIN_DISCORDANT = 6


class InputError(Exception):
    pass


def load(path):
    trials, meta, seen = [], {}, set()
    try:
        fh = open(path, encoding="utf-8")
    except OSError as e:
        raise InputError("cannot read %s: %s" % (path, e))
    with fh:
        for n, line in enumerate(fh, 1):
            line = line.strip()
            if not line:
                continue
            try:
                obj = json.loads(line)
            except ValueError as e:
                raise InputError("%s:%d invalid JSON: %s" % (path, n, e))
            if not isinstance(obj, dict):
                raise InputError("%s:%d not an object" % (path, n))
            if "_meta" in obj:
                meta.update(obj["_meta"] or {})
                continue
            cid = obj.get("case_id")
            if not isinstance(cid, str) or not cid:
                raise InputError("%s:%d missing case_id" % (path, n))
            if obj.get("pass") not in (True, False, None):
                raise InputError("%s:%d pass must be true/false/null" % (path, n))
            key = (cid, obj.get("trial", 0))
            if key in seen:
                raise InputError("%s:%d duplicate case_id/trial %r" % (path, n, key))
            seen.add(key)
            for f in ("latency_ms", "cost_usd"):
                v = obj.get(f)
                if v is not None and (not isinstance(v, (int, float)) or isinstance(v, bool) or v < 0 or math.isnan(v)):
                    raise InputError("%s:%d %s must be a non-negative number or null" % (path, n, f))
            trials.append(obj)
    if not trials:
        raise InputError("%s has no trials" % path)
    return trials, meta


def percentile(samples, p):
    """Nearest-rank percentile."""
    if not samples:
        return None
    s = sorted(samples)
    rank = max(1, math.ceil(p / 100.0 * len(s)))
    return s[rank - 1]


def mcnemar_exact(b, c):
    n = b + c
    if n == 0:
        return 1.0
    k = min(b, c)
    tail = sum(math.comb(n, i) for i in range(k + 1)) / 2.0 ** n
    return min(1.0, 2 * tail)


def summarize(trials):
    by_case = defaultdict(list)
    for t in trials:
        by_case[t["case_id"]].append(t)
    n = len(trials)
    passed = sum(1 for t in trials if t.get("pass") is True)
    errors = sum(1 for t in trials if t.get("pass") is None)
    tags = defaultdict(lambda: [0, 0])
    for t in trials:
        for tag in t.get("tags") or []:
            tags[tag][1] += 1
            if t.get("pass") is True:
                tags[tag][0] += 1
    lat = [t["latency_ms"] for t in trials if t.get("pass") is not None and t.get("latency_ms") is not None]
    tag_lat = defaultdict(list)
    for t in trials:
        if t.get("pass") is not None and t.get("latency_ms") is not None:
            for tag in t.get("tags") or []:
                tag_lat[tag].append(t["latency_ms"])
    examples = {}
    for t in trials:
        if t.get("pass") is not True and t["case_id"] not in examples:
            examples[t["case_id"]] = (t.get("expected"), t.get("output"), t.get("error"))
    costs = [t.get("cost_usd") for t in trials]
    cost_known = all(c is not None for c in costs)
    known = [c for c in costs if c is not None]
    sessions = defaultdict(float)
    session_unknown = set()
    for t in trials:
        sid = t.get("session_id")
        if sid is None:
            continue
        sid = (sid, t.get("trial", 0))
        if t.get("cost_usd") is None:
            session_unknown.add(sid)
        else:
            sessions[sid] += t["cost_usd"]
    return {
        "trials": n,
        "cases": len(by_case),
        "pass_rate": passed / n,
        "error_rate": errors / n,
        "tag_pass_rate": {k: v[0] / v[1] for k, v in sorted(tags.items())},
        "case_pass": {cid: all(t.get("pass") is True for t in ts) for cid, ts in by_case.items()},
        "p50_ms": percentile(lat, 50),
        "p95_ms": percentile(lat, 95),
        "latency_samples": len(lat),
        "tag_latency": {k: (percentile(v, 50), percentile(v, 95), len(v)) for k, v in sorted(tag_lat.items())},
        "fail_examples": examples,
        "cost_known": cost_known,
        "cost_per_call_usd": (sum(known) / len(known)) if cost_known and known else None,
        "cost_per_session_usd": (sum(sessions.values()) / len(sessions)) if sessions and not session_unknown else None,
        "sessions": len(set(sessions) | session_unknown),
        "total_cost_usd": sum(known) if cost_known else None,
        "known_cost_usd": sum(known),
    }


def pct_change(b, c):
    if b is None or c is None:
        return None
    if b == 0:
        return 0.0 if c == 0 else float("inf")
    return (c - b) / b * 100.0


def fmt(v, kind):
    if v is None:
        return "n/a"
    if kind == "rate":
        return "%.1f%%" % (v * 100)
    if kind == "ms":
        return "%.4g" % v
    if kind == "usd":
        return "$%.5f" % v
    if kind == "pct":
        return "%+.1f%%" % v
    if kind == "pts":
        return "%.1f pts" % (v * 100)
    return str(v)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--candidate", required=True)
    ap.add_argument("--baseline")
    ap.add_argument("--budget")
    ap.add_argument("--out", help="write the markdown report here as well as stdout")
    ap.add_argument("--json", dest="json_out", help="write machine-readable results here")
    args = ap.parse_args()

    try:
        cand_t, cand_meta = load(args.candidate)
        base_t, base_meta = load(args.baseline) if args.baseline else (None, {})
        budget = {}
        if args.budget:
            with open(args.budget, encoding="utf-8") as fh:
                budget = json.load(fh)
            if not isinstance(budget, dict):
                raise InputError("budget must be a JSON object")
    except (InputError, OSError, ValueError) as e:
        print("error: %s" % e, file=sys.stderr)
        return 2

    harness_problems = []
    for name, meta in (("candidate", cand_meta), ("baseline", base_meta)):
        if meta.get("incomplete"):
            harness_problems.append("%s run is marked incomplete (%s)" % (name, meta.get("reason", "no reason given")))

    missing, extra = [], []
    if base_t is not None:
        b_ids = {t["case_id"] for t in base_t}
        c_ids = {t["case_id"] for t in cand_t}
        missing = sorted(b_ids - c_ids)
        extra = sorted(c_ids - b_ids)
        common = b_ids & c_ids
        if not common:
            print("error: baseline and candidate share no case ids", file=sys.stderr)
            return 2
        base_t = [t for t in base_t if t["case_id"] in common]
        cand_t = [t for t in cand_t if t["case_id"] in common]

    cand = summarize(cand_t)
    base = summarize(base_t) if base_t is not None else None
    for name, s in (("candidate", cand), ("baseline", base)):
        if s and s["error_rate"] > HARNESS_ERROR_RATE:
            harness_problems.append("%s error rate %.0f%% > %.0f%%: harness failure, not a quality result"
                                    % (name, s["error_rate"] * 100, HARNESS_ERROR_RATE * 100))

    regressions, fixes, p_value, significance = [], [], None, "n/a (no baseline)"
    if base:
        for cid in sorted(cand["case_pass"]):
            bp, cp = base["case_pass"][cid], cand["case_pass"][cid]
            if bp and not cp:
                regressions.append(cid)
            elif cp and not bp:
                fixes.append(cid)
        p_value = mcnemar_exact(len(regressions), len(fixes))
        if len(regressions) + len(fixes) < MIN_DISCORDANT:
            significance = "inconclusive (%d changed cases; need >= %d)" % (len(regressions) + len(fixes), MIN_DISCORDANT)
        elif p_value < 0.05:
            significance = "significant (McNemar p=%.3f)" % p_value
        else:
            significance = "inconclusive (McNemar p=%.3f)" % p_value

    checks = []  # (name, value, limit, status)

    def check(name, value, limit, ok, kind):
        if value is None:
            status = "UNVERIFIED"
        else:
            status = "PASS" if ok(value, limit) else "FAIL"
        checks.append((name, fmt(value, kind), fmt(limit, kind if kind != "count" else None), status))

    le = lambda v, l: v <= l
    ge = lambda v, l: v >= l
    need_base = lambda: base is not None

    if "min_pass_rate" in budget:
        check("pass rate", cand["pass_rate"], budget["min_pass_rate"], ge, "rate")
    for tag, lim in sorted((budget.get("tag_min_pass_rate") or {}).items()):
        check("pass rate [%s]" % tag, cand["tag_pass_rate"].get(tag), lim, ge, "rate")
    if "max_error_rate" in budget:
        check("error rate", cand["error_rate"], budget["max_error_rate"], le, "rate")
    if "max_p50_ms" in budget:
        check("p50 ms", cand["p50_ms"], budget["max_p50_ms"], le, "ms")
    if "max_p95_ms" in budget:
        check("p95 ms", cand["p95_ms"], budget["max_p95_ms"], le, "ms")
    if "max_cost_per_call_usd" in budget:
        check("cost/call", cand["cost_per_call_usd"], budget["max_cost_per_call_usd"], le, "usd")
    if "max_cost_per_session_usd" in budget:
        check("cost/session", cand["cost_per_session_usd"], budget["max_cost_per_session_usd"], le, "usd")
    if "max_run_cost_usd" in budget:
        spent = cand["known_cost_usd"] + (base["known_cost_usd"] if base else 0)
        known = cand["cost_known"] and (base is None or base["cost_known"])
        check("eval run cost (all variants)", spent if known else None, budget["max_run_cost_usd"], le, "usd")
    if need_base():
        if "max_pass_rate_drop" in budget:
            check("pass rate drop", base["pass_rate"] - cand["pass_rate"], budget["max_pass_rate_drop"], le, "pts")
        for tag, lim in sorted((budget.get("max_tag_pass_rate_drop") or {}).items()):
            b, c = base["tag_pass_rate"].get(tag), cand["tag_pass_rate"].get(tag)
            check("pass rate drop [%s]" % tag, None if b is None or c is None else b - c, lim, le, "pts")
        if "max_new_failures" in budget:
            check("new failures", len(regressions), budget["max_new_failures"], le, "count")
        if "max_p95_increase_pct" in budget:
            check("p95 change", pct_change(base["p95_ms"], cand["p95_ms"]), budget["max_p95_increase_pct"], le, "pct")
        if "max_cost_increase_pct" in budget:
            check("cost/call change", pct_change(base["cost_per_call_usd"], cand["cost_per_call_usd"]),
                  budget["max_cost_increase_pct"], le, "pct")
    else:
        for k in ("max_pass_rate_drop", "max_tag_pass_rate_drop", "max_new_failures", "max_p95_increase_pct", "max_cost_increase_pct"):
            if k in budget:
                checks.append((k, "n/a", str(budget[k]), "SKIPPED (no baseline)"))
    if missing:
        checks.append(("cases missing from candidate", str(len(missing)), "0", "FAIL"))

    # ---- report ----
    L = []
    L.append("# Eval comparison\n")
    L.append("- candidate: `%s` (%d cases, %d trials)" % (args.candidate, cand["cases"], cand["trials"]))
    if base:
        L.append("- baseline: `%s` (%d cases, %d trials), compared on %d common cases"
                 % (args.baseline, base["cases"], base["trials"], cand["cases"]))
    if missing:
        L.append("- cases missing from candidate: %s" % ", ".join(missing))
    if extra:
        L.append("- cases only in candidate (not compared): %s" % ", ".join(extra))
    for h in harness_problems:
        L.append("- **HARNESS PROBLEM:** %s" % h)
    L.append("")
    L.append("| metric | baseline | candidate | delta |")
    L.append("|---|---|---|---|")

    def row(label, key, kind, delta_kind):
        b = base[key] if base else None
        c = cand[key]
        if b is None or c is None:
            d = None
        elif delta_kind == "abs":
            d = (c - b) * 100 if kind == "rate" else c - b
        else:
            d = pct_change(b, c)
        dtxt = "n/a" if d is None else ("%+.1f pts" % d if kind == "rate" else fmt(d, "pct"))
        L.append("| %s | %s | %s | %s |" % (label, fmt(b, kind), fmt(c, kind), dtxt))

    row("pass rate", "pass_rate", "rate", "abs")
    row("error rate", "error_rate", "rate", "abs")
    tag_names = sorted(set(cand["tag_pass_rate"]) | set(base["tag_pass_rate"] if base else []))
    for tag in tag_names:
        b = base["tag_pass_rate"].get(tag) if base else None
        c = cand["tag_pass_rate"].get(tag)
        d = "n/a" if b is None or c is None else "%+.1f pts" % ((c - b) * 100)
        L.append("| pass rate [%s] | %s | %s | %s |" % (tag, fmt(b, "rate"), fmt(c, "rate"), d))
    row("p50 ms", "p50_ms", "ms", "pct")
    row("p95 ms", "p95_ms", "ms", "pct")
    for tag in tag_names:
        bl = base["tag_latency"].get(tag) if base else None
        cl = cand["tag_latency"].get(tag)
        for i, name in ((0, "p50"), (1, "p95")):
            b = bl[i] if bl else None
            c = cl[i] if cl else None
            L.append("| %s ms [%s] | %s | %s | %s |" % (name, tag, fmt(b, "ms"), fmt(c, "ms"), fmt(pct_change(b, c), "pct")))
    row("cost/call", "cost_per_call_usd", "usd", "pct")
    row("cost/session", "cost_per_session_usd", "usd", "pct")
    row("total cost", "total_cost_usd", "usd", "pct")
    L.append("")
    if cand["latency_samples"] < MIN_P95_SAMPLES or (base and base["latency_samples"] < MIN_P95_SAMPLES):
        L.append("- p95 is low-confidence: fewer than %d latency samples." % MIN_P95_SAMPLES)
    if not cand["cost_known"] or (base and not base["cost_known"]):
        L.append("- cost is unknown for some trials (cost_usd null); cost metrics are n/a.")
    if base:
        L.append("- regressions (pass -> fail): %s" % (", ".join(regressions) or "none"))
        L.append("- fixes (fail -> pass): %s" % (", ".join(fixes) or "none"))
        if regressions:
            L.append("")
            L.append("| regressed case | expected | candidate output / error |")
            L.append("|---|---|---|")
            clip = lambda v: "n/a" if v is None else json.dumps(v, ensure_ascii=False)[:120].replace("|", "\\|")
            for cid in regressions:
                exp, out, err = cand["fail_examples"].get(cid, (None, None, None))
                L.append("| %s | %s | %s |" % (cid, clip(exp), clip(out if err is None else "error: " + str(err))))
            L.append("")
    L.append("- significance: %s" % significance)
    L.append("")
    if checks:
        L.append("## Budget\n")
        L.append("| check | value | limit | status |")
        L.append("|---|---|---|---|")
        for c in checks:
            L.append("| %s | %s | %s | %s |" % c)
        L.append("")

    failed = [c[0] + (" (unverified)" if c[3] == "UNVERIFIED" else "") for c in checks if c[3] in ("FAIL", "UNVERIFIED")]
    if harness_problems:
        verdict, code = "HARNESS FAILURE - results are not a quality verdict", 2
    elif failed:
        verdict, code = "FAIL: " + ", ".join(failed), 1
    elif base and significance.startswith("inconclusive") and (fixes or regressions):
        verdict, code = "PASS budgets; quality change inconclusive", 0
    else:
        verdict, code = "PASS", 0
    if code == 0 and significance.startswith("significant"):
        verdict += "; quality %s" % ("improved" if len(fixes) > len(regressions) else "regressed")
    L.append("**Verdict:** %s" % verdict)
    report = "\n".join(L) + "\n"

    print(report)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            fh.write(report)
    if args.json_out:
        drop = lambda s: {k: v for k, v in s.items() if k not in ("case_pass", "fail_examples")} if s else None
        with open(args.json_out, "w", encoding="utf-8") as fh:
            json.dump({"candidate": drop(cand), "baseline": drop(base), "regressions": regressions,
                       "fixes": fixes, "mcnemar_p": p_value, "significance": significance,
                       "missing_cases": missing, "extra_cases": extra, "checks": checks,
                       "harness_problems": harness_problems, "verdict": verdict, "exit_code": code}, fh, indent=2)
    return code


if __name__ == "__main__":
    sys.exit(main())
