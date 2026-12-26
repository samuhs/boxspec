#!/usr/bin/env python3
"""Analyze Experiment 5 (C3 real exporter output) against C2 (Exp2), B and A (pilot).

Same bootstrap method as runner/analyze_c2.py: difference of means, 10,000 resamples,
deterministic seed 20261224 + int(sha256("20261224|scope|pair|metric")[:8], big) % 1000000.
"""
from __future__ import annotations

import csv
import json
import os
import math
import statistics
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

ROOT = Path(os.environ.get("BOXSPEC_EXP_ROOT", Path(__file__).resolve().parent.parent))  # experiments/export-vs-prose
sys.path.insert(0, str(ROOT / "runner"))
from analyze import extract_agent_metrics, extract_responder_metrics, mean_sd_minmax  # noqa: E402
from analyze_c2 import bootstrap_diff_ci, det_seed  # noqa: E402

EXP5 = ROOT / "exp5_c3_real_exporter"
RAW_OLD = ROOT / "results" / "raw"
FLOWS = ["superpowers", "pstack", "aihero"]
DIFF_METRICS = ["total_tokens_excl_cache_read", "total_tokens_incl_cache_read", "questions_count", "tests_passed"]


def wall_min(a: str, b: str) -> float:
    return (datetime.fromisoformat(b) - datetime.fromisoformat(a)).total_seconds() / 60.0


def old_rows() -> list[dict[str, Any]]:
    rows = []
    for f in sorted(RAW_OLD.glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        if d.get("input") not in ("A", "B", "C2"):
            continue
        u = extract_agent_metrics(d.get("agent_rounds", []))
        rows.append({
            "run_id": d["run_id"], "flow": d["flow"], "input": d["input"], "rep": d["rep"],
            "total_tokens_excl_cache_read": u["total_excl_cache_read"],
            "total_tokens_incl_cache_read": u["total_incl_cache_read"],
            "questions_count": d["questions_count"],
            "tests_passed": d["acceptance_summary"]["passed"],
            "num_turns": u["num_turns"],
            "wall_duration_min": round(wall_min(d["started_at"], d["finished_at"]), 3),
            "is_error": d["is_error"],
        })
    return rows


def mu_sum(mu: dict[str, Any], keys: tuple[str, ...]) -> int:
    return sum(int(v.get(k, 0) or 0) for v in mu.values() for k in keys)


EXCL = ("inputTokens", "outputTokens", "cacheCreationInputTokens")
READ = ("cacheReadInputTokens",)


def c3_rows() -> tuple[list[dict[str, Any]], list[str]]:
    rows, problems = [], []
    for f in sorted((EXP5 / "raw").glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        if d.get("status") != "done":
            problems.append(f"{d.get('run_id')}: status={d.get('status')}")
            continue
        u = extract_agent_metrics(d.get("agent_rounds", []))
        ru = extract_responder_metrics(d.get("responder_rounds", []))
        fp = d["first_pass_acceptance"]
        corr = [c for c in d.get("corrections", []) if not c.get("aborted")]
        last_mu = None
        for c in reversed(corr):
            p = c.get("payload") or {}
            if p.get("modelUsage"):
                last_mu = p["modelUsage"]
                break
        fp_mu = d.get("first_pass_mu") or {}
        if last_mu is not None:
            corr_excl = mu_sum(last_mu, EXCL) - sum(fp_mu.get(k, 0) for k in ("input_tokens", "output_tokens", "cache_creation_input_tokens"))
            corr_incl = corr_excl + mu_sum(last_mu, READ) - fp_mu.get("cache_read_input_tokens", 0)
        else:
            corr_excl = corr_incl = 0
        rows.append({
            "run_id": d["run_id"], "order": d["order"], "flow": d["flow"], "input": "C3", "rep": d["rep"],
            "attempt_name": d.get("attempt_name"), "prior_attempts": len(d.get("prior_attempts", [])),
            "worker_id": d.get("worker_id"), "ports": f"{d['ports']['orders']}/{d['ports']['stock']}",
            "total_tokens_excl_cache_read": u["total_excl_cache_read"],
            "total_tokens_incl_cache_read": u["total_incl_cache_read"],
            "questions_count": d["questions_count"], "resume_rounds": d["resume_rounds"],
            "responder_tokens_excl_cache_read": ru["total_excl_cache_read"],
            "tests_passed": fp["passed"], "failing_first": " ".join(fp.get("failing", [])),
            "num_turns": u["num_turns"],
            "first_pass_wall_min": round(d["first_pass_wall_s"] / 60.0, 3),
            "correction_rounds": len(corr),
            "correction_tokens_excl_cache_read": corr_excl,
            "correction_tokens_incl_cache_read": corr_incl,
            "correction_wall_min": round(sum(c.get("wall_s", 0) for c in corr) / 60.0, 3),
            "final_passed": d.get("current_passed"),
            "reached_100": d.get("reached_100"), "censored": d.get("censored"),
            "tokens_to_100_excl_cache_read": u["total_excl_cache_read"] + corr_excl,
            "is_error": d.get("is_error"), "hit_max_turns": d.get("hit_max_turns"), "hit_timeout": d.get("hit_timeout"),
            "models_used": ";".join(u["models_used"]),
        })
    rows.sort(key=lambda r: r["order"])
    return rows, problems


def evaluate(rows, scope, x, y, pair):
    xs = [r for r in rows if (scope == "POOLED" or r["flow"] == scope) and r["input"] == x]
    ys = [r for r in rows if (scope == "POOLED" or r["flow"] == scope) and r["input"] == y]
    out = {"n_x": len(xs), "n_y": len(ys)}
    for m in DIFF_METRICS:
        out[m] = bootstrap_diff_ci([float(r[m]) for r in xs], [float(r[m]) for r in ys], seed=det_seed(scope, pair, m))
    return out


def main() -> int:
    c3, problems = c3_rows()
    rows = c3 + old_rows()
    if c3:
        with open(EXP5 / "c3_runs.csv", "w", newline="", encoding="utf-8") as fh:
            w = csv.DictWriter(fh, fieldnames=list(c3[0].keys()))
            w.writeheader()
            w.writerows(c3)
    summary = {}
    for scope in FLOWS + ["POOLED"]:
        for inp in ["A", "B", "C2", "C3"]:
            sub = [r for r in rows if (scope == "POOLED" or r["flow"] == scope) and r["input"] == inp]
            summary[f"{scope}|{inp}"] = {"n": len(sub), **{m: mean_sd_minmax([float(r[m]) for r in sub]) for m in DIFF_METRICS}}
    comps = {}
    for scope in FLOWS + ["POOLED"]:
        comps[scope] = {p: evaluate(rows, scope, "C3", y, p) for p, y in [("C3_minus_C2", "C2"), ("C3_minus_B", "B"), ("C3_minus_A", "A")]}
    no_out = [r for r in rows if r["run_id"] != "pstack_B_r3"]
    sens = {"note": "Post-hoc, not pre-registered: excluding pstack_B_r3",
            "POOLED_C3_minus_B": evaluate(no_out, "POOLED", "C3", "B", "C3_minus_B_no_outlier"),
            "pstack_C3_minus_B": evaluate(no_out, "pstack", "C3", "B", "C3_minus_B_no_outlier")}
    pooled = comps["POOLED"]["C3_minus_C2"]["tests_passed"]
    crit = {
        "all_15_of_15": len(c3) == 9 and all(r["tests_passed"] == 15 for r in c3),
        "all_zero_questions": len(c3) == 9 and all(r["questions_count"] == 0 for r in c3),
        "fidelity_ci_includes_or_above_zero": (not math.isnan(pooled["ci_high"])) and pooled["ci_high"] >= 0,
        "n_c3": len(c3),
    }
    crit["reproduces_C2"] = bool(crit["all_15_of_15"] and crit["all_zero_questions"] and crit["fidelity_ci_includes_or_above_zero"])
    out = {"problems": problems, "criterion": crit, "summary": summary, "comparisons": comps, "sensitivity": sens,
           "medians": {inp: {m: statistics.median([float(r[m]) for r in rows if r["input"] == inp]) for m in DIFF_METRICS}
                       for inp in ["A", "B", "C2", "C3"] if any(r["input"] == inp for r in rows)}}
    (EXP5 / "c3_analysis.json").write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({"problems": problems, "criterion": crit}, indent=1))
    for r in c3:
        print(r["run_id"], r["tests_passed"], r["questions_count"], r["total_tokens_excl_cache_read"], r["correction_rounds"], r["final_passed"], r["prior_attempts"])
    for scope in FLOWS + ["POOLED"]:
        for p, v in comps[scope].items():
            print(scope, p, " | ".join(f"{m}: {v[m]['diff']:.2f} [{v[m]['ci_low']:.2f}; {v[m]['ci_high']:.2f}]" for m in DIFF_METRICS))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
