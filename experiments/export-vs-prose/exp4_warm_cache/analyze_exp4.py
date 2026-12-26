#!/usr/bin/env python3
"""Analyze Experiment 4 (warm-cache cost-to-correct). Same bootstrap method as Exp3; deterministic SHA-256 seeds."""
from __future__ import annotations

import csv
import glob
import hashlib
import json
import os
import math
import random
import statistics
from datetime import datetime
from pathlib import Path
from typing import Any

ROOT = Path(os.environ.get("BOXSPEC_EXP_ROOT", Path(__file__).resolve().parent.parent))  # experiments/export-vs-prose
EXP4 = ROOT / "exp4_warm_cache"
RAW4 = EXP4 / "raw"
CFG4 = EXP4 / "claude-configs-runs"
OUT = EXP4 / "results"
EXP3_RUNS = ROOT / "exp3_cost_to_correct" / "results" / "exp3_runs.csv"
SEED = 20261224
BOOT_N = 10000
INPUTS = ["A", "B", "C", "C2"]
FLOWS = ["superpowers", "pstack", "aihero"]
PAIRS = [("C_minus_A", "C", "A"), ("C2_minus_A", "C2", "A"), ("B_minus_A", "B", "A"), ("C_minus_B", "C", "B"), ("C2_minus_B", "C2", "B")]


def det_seed(scope: str, pair: str, metric: str) -> int:
    h = hashlib.sha256(f"{SEED}|{scope}|{pair}|{metric}|exp4".encode()).digest()
    return SEED + int.from_bytes(h[:8], "big") % 1000000


def boot_ci(x: list[float], y: list[float], seed: int) -> dict[str, float]:
    if not x or not y:
        return {"diff": math.nan, "ci_low": math.nan, "ci_high": math.nan}
    rng = random.Random(seed)
    obs = statistics.mean(x) - statistics.mean(y)
    nx, ny = len(x), len(y)
    d = sorted(statistics.mean([x[rng.randrange(nx)] for _ in range(nx)]) - statistics.mean([y[rng.randrange(ny)] for _ in range(ny)]) for _ in range(BOOT_N))
    return {"diff": obs, "ci_low": d[int(0.025 * BOOT_N)], "ci_high": d[int(0.975 * BOOT_N)]}


def excl(t: dict[str, int]) -> int:
    return t["input_tokens"] + t["output_tokens"] + t["cache_creation_input_tokens"]


def mu_totals(mu: dict[str, Any]) -> dict[str, int]:
    g = lambda k: sum(int(v.get(k, 0) or 0) for v in mu.values())
    return {"input_tokens": g("inputTokens"), "output_tokens": g("outputTokens"),
            "cache_creation_input_tokens": g("cacheCreationInputTokens"), "cache_read_input_tokens": g("cacheReadInputTokens")}


def responder_tokens(state: dict[str, Any]) -> tuple[int, int]:
    e = i = 0
    for rr in state.get("responder_rounds", []):
        p = rr.get("payload") or {}
        if p.get("modelUsage"):
            t = mu_totals(p["modelUsage"])
            e += excl(t)
            i += excl(t) + t["cache_read_input_tokens"]
    return e, i


def find_session(name: str, sid: str) -> str | None:
    hits = glob.glob(str(CFG4 / name / "projects" / "*" / f"{sid}.jsonl"))
    return hits[0] if hits else None


def transcript_calls(session_file: str) -> list[dict[str, Any]]:
    files = [session_file] + sorted(glob.glob(session_file[:-6] + "/subagents/*.jsonl"))
    seen: set[str] = set()
    calls = []
    for f in files:
        for line in open(f, encoding="utf-8"):
            try:
                l = json.loads(line)
            except json.JSONDecodeError:
                continue
            if l.get("type") != "assistant":
                continue
            m = l.get("message") or {}
            mid = m.get("id")
            u = m.get("usage")
            if not mid or not u or mid in seen:
                continue
            seen.add(mid)
            calls.append({
                "ts": l.get("timestamp"), "id": mid,
                "input_tokens": int(u.get("input_tokens", 0) or 0),
                "output_tokens": int(u.get("output_tokens", 0) or 0),
                "cache_creation_input_tokens": int(u.get("cache_creation_input_tokens", 0) or 0),
                "cache_read_input_tokens": int(u.get("cache_read_input_tokens", 0) or 0),
            })
    calls.sort(key=lambda c: c["ts"] or "")
    return calls


def warm_diag(state: dict[str, Any]) -> dict[str, Any]:
    corr = [c for c in state.get("corrections", []) if not c.get("aborted")]
    if not corr:
        return {}
    sf = find_session(state["attempt_name"], state["session_id"])
    if not sf:
        return {"session_file_found": False}
    calls = transcript_calls(sf)
    start_z = datetime.fromisoformat(corr[0]["started_at"]).strftime("%Y-%m-%dT%H:%M:%S")
    prefix = calls[0]["cache_read_input_tokens"] if calls else 0
    for i, c in enumerate(calls):
        if (c["ts"] or "")[:19] >= start_z and i > 0:
            prev = calls[i - 1]
            prev_prompt = prev["input_tokens"] + prev["cache_creation_input_tokens"] + prev["cache_read_input_tokens"]
            cold = c["cache_read_input_tokens"] <= 1.5 * max(prefix, 1) and c["cache_creation_input_tokens"] >= 0.5 * prev_prompt
            return {"session_file_found": True, "first_corr_call_cache_read": c["cache_read_input_tokens"],
                    "first_corr_call_cache_creation": c["cache_creation_input_tokens"], "prev_prompt": prev_prompt,
                    "prefix_cache_read": prefix, "cold_by_exp3_posthoc_rule": cold}
    return {"session_file_found": True, "first_corr_call_found": False}


def tukey_outliers(vals: dict[str, float]) -> tuple[list[str], float, float]:
    q1, _, q3 = statistics.quantiles(list(vals.values()), n=4, method="exclusive")
    iqr = q3 - q1
    lo, hi = q1 - 1.5 * iqr, q3 + 1.5 * iqr
    return sorted(k for k, v in vals.items() if v > hi or v < lo), lo, hi


def summarize(rows: list[dict[str, Any]], metrics: list[str]) -> list[dict[str, Any]]:
    summary = []
    for scope in FLOWS + ["POOLED"]:
        for inp in INPUTS:
            sub = [x for x in rows if (scope == "POOLED" or x["flow"] == scope) and x["input"] == inp]
            if not sub:
                continue
            s: dict[str, Any] = {"scope": scope, "input": inp, "n": len(sub),
                                 "first_pass_passed_mean": round(statistics.mean(x["first_pass_passed"] for x in sub), 3),
                                 "pct_needing_correction": round(100 * sum(x["needed_correction"] for x in sub) / len(sub), 1),
                                 "n_reached_100": sum(x["reached_100"] for x in sub),
                                 "n_censored": sum(x["censored"] for x in sub),
                                 "questions_mean": round(statistics.mean(x["questions_count"] for x in sub), 3)}
            for m in metrics:
                v = [float(x[m]) for x in sub]
                s[f"{m}_mean"] = round(statistics.mean(v), 1)
                s[f"{m}_median"] = round(statistics.median(v), 1)
            s["total_wall_s_sum"] = round(sum(x["total_wall_s"] for x in sub), 1)
            summary.append(s)
    return summary


def compare(rows: list[dict[str, Any]], metrics: list[str], tag: str) -> dict[str, Any]:
    res: dict[str, Any] = {}
    for scope in FLOWS + ["POOLED"]:
        res[scope] = {}
        for pname, a, b in PAIRS:
            xs = [x for x in rows if (scope == "POOLED" or x["flow"] == scope) and x["input"] == a]
            ys = [x for x in rows if (scope == "POOLED" or x["flow"] == scope) and x["input"] == b]
            res[scope][pname] = {m: boot_ci([float(x[m]) for x in xs], [float(y[m]) for y in ys], det_seed(scope, pname + tag, m)) for m in metrics}
            res[scope][pname]["n_x"] = len(xs)
            res[scope][pname]["n_y"] = len(ys)
    return res


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    sched = json.loads((EXP4 / "schedule_exp4.json").read_text(encoding="utf-8"))
    rows = []
    for item in sched["runs"]:
        rid = item["run_id"]
        sp = RAW4 / f"{rid}.json"
        st = json.loads(sp.read_text(encoding="utf-8")) if sp.exists() else {}
        done = st.get("status") == "done"
        fp = int(st.get("first_pass_acceptance", {}).get("passed", 0)) if st else 0
        fp_mu = st.get("first_pass_mu") or {"input_tokens": 0, "output_tokens": 0, "cache_creation_input_tokens": 0, "cache_read_input_tokens": 0}
        corr = [c for c in st.get("corrections", []) if not c.get("aborted")]
        last_mu = None
        for c in reversed(corr):
            p = c.get("payload") or {}
            if p.get("modelUsage"):
                last_mu = mu_totals(p["modelUsage"])
                break
        final_mu = last_mu or fp_mu
        resp_e, resp_i = responder_tokens(st) if st else (0, 0)
        final_passed = int(st.get("current_passed", fp)) if st else fp
        row: dict[str, Any] = {
            "run_id": rid, "flow": item["flow"], "input": item["input"], "rep": item["rep"], "order": item["order"],
            "status": st.get("status", "missing"),
            "attempt_name": st.get("attempt_name"),
            "n_prior_attempts": len(st.get("prior_attempts", [])),
            "first_pass_passed": fp,
            "questions_count": int(st.get("questions_count", 0)),
            "responder_resume_rounds": int(st.get("resume_rounds", 0)),
            "hit_max_turns": bool(st.get("hit_max_turns", False)),
            "first_pass_tokens_excl_cache_read": excl(fp_mu),
            "first_pass_cache_read": fp_mu["cache_read_input_tokens"],
            "responder_tokens_excl_cache_read": resp_e,
            "first_pass_wall_s": round(float(st.get("first_pass_wall_s", 0)), 1),
            "needed_correction": fp < 15,
            "correction_rounds": len(corr),
            "final_passed": final_passed,
            "reached_100": done and final_passed >= 15,
            "censored": done and final_passed < 15,
            "correction_tokens_excl_cache_read": (excl(last_mu) - excl(fp_mu)) if last_mu else 0,
            "correction_cache_read": (last_mu["cache_read_input_tokens"] - fp_mu["cache_read_input_tokens"]) if last_mu else 0,
            "correction_wall_s": round(sum(float(c.get("wall_s", 0)) for c in corr), 1),
            "gap_first_score_to_corr_s": corr[0].get("gap_since_prev_score_s") if corr else None,
            "session_changed": any(c.get("session_changed") for c in corr),
            "round_trace": " > ".join([str(fp)] + [str(c["acceptance"]["passed"]) if c.get("acceptance") else "?" for c in corr]),
        }
        row["total_tokens_excl_cache_read"] = excl(final_mu)
        row["total_cache_read"] = final_mu["cache_read_input_tokens"]
        row["total_tokens_incl_cache_read"] = excl(final_mu) + final_mu["cache_read_input_tokens"]
        row["total_wall_s"] = round(row["first_pass_wall_s"] + row["correction_wall_s"], 1)
        row["rounds_censored_as_6"] = 6 if row["censored"] else row["correction_rounds"]
        d = warm_diag(st) if st else {}
        row["first_corr_call_cache_read"] = d.get("first_corr_call_cache_read")
        row["first_corr_call_cache_creation"] = d.get("first_corr_call_cache_creation")
        row["cold_by_exp3_posthoc_rule"] = d.get("cold_by_exp3_posthoc_rule")
        rows.append(row)

    with open(OUT / "exp4_runs.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)

    metrics = ["correction_rounds", "total_tokens_excl_cache_read", "total_tokens_incl_cache_read", "total_wall_s",
               "first_pass_tokens_excl_cache_read", "correction_tokens_excl_cache_read", "correction_wall_s", "rounds_censored_as_6"]
    summary = summarize(rows, metrics)
    with open(OUT / "exp4_summary.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(summary[0].keys()))
        w.writeheader()
        w.writerows(summary)

    comps = compare(rows, metrics, "")
    outliers, lo, hi = tukey_outliers({x["run_id"]: float(x["total_tokens_excl_cache_read"]) for x in rows})
    sens = compare([x for x in rows if x["run_id"] not in outliers], metrics, "_no_outlier")

    verdict = {}
    for c in ("C", "C2"):
        p = comps["POOLED"][f"{c}_minus_A"]
        for tokm in ("total_tokens_excl_cache_read", "total_tokens_incl_cache_read"):
            verdict[f"{c}_vs_A__{tokm}"] = {
                "tokens_diff": p[tokm]["diff"], "tokens_ci": [p[tokm]["ci_low"], p[tokm]["ci_high"]],
                "rounds_diff": p["correction_rounds"]["diff"],
                "wins_primary_ci": p[tokm]["ci_high"] < 0,
                "wins_literal_exp3": p[tokm]["diff"] < 0 and p["correction_rounds"]["diff"] < 0,
            }

    # Exp3 comparison (descriptive)
    exp3 = list(csv.DictReader(open(EXP3_RUNS, encoding="utf-8")))
    exp3_summary = {}
    for inp in INPUTS:
        sub = [x for x in exp3 if x["input"] == inp]
        exp3_summary[inp] = {
            "first_pass_passed_mean": round(statistics.mean(int(x["first_pass_passed"]) for x in sub), 3),
            "pct_needing_correction": round(100 * sum(x["needed_correction"] == "True" for x in sub) / len(sub), 1),
            "correction_rounds_mean": round(statistics.mean(int(x["correction_rounds"]) for x in sub), 3),
            "total_tokens_excl_mean": round(statistics.mean(int(x["total_tokens_excl_cache_read"]) for x in sub), 1),
            "total_tokens_adj_posthoc_mean": round(statistics.mean(int(x["total_tokens_adj_posthoc"]) for x in sub), 1),
            "total_tokens_incl_mean": round(statistics.mean(int(x["total_tokens_incl_cache_read"]) for x in sub), 1),
            "total_wall_s_mean": round(statistics.mean(float(x["total_wall_s"]) for x in sub), 1),
            "correction_tokens_excl_mean_among_corrected": round(statistics.mean([int(x["correction_tokens_excl_cache_read"]) for x in sub if x["needed_correction"] == "True"]), 1) if any(x["needed_correction"] == "True" for x in sub) else None,
        }
    exp4_corr = {}
    for inp in INPUTS:
        sub = [x for x in rows if x["input"] == inp and x["needed_correction"]]
        exp4_corr[inp] = round(statistics.mean(x["correction_tokens_excl_cache_read"] for x in sub), 1) if sub else None

    analysis = {
        "n_runs": len(rows),
        "not_done": [x["run_id"] for x in rows if x["status"] != "done"],
        "censored": [x["run_id"] for x in rows if x["censored"]],
        "session_changed": [x["run_id"] for x in rows if x["session_changed"]],
        "retried": {x["run_id"]: x["n_prior_attempts"] for x in rows if x["n_prior_attempts"]},
        "bootstrap_resamples": BOOT_N,
        "seed_method": "20261224 + int(sha256('20261224|scope|pair|metric|exp4')[:8],'big') % 1000000",
        "summary": summary, "comparisons": comps,
        "tukey": {"low": lo, "high": hi, "outliers": outliers},
        "sensitivity_no_outliers": sens,
        "verdict": verdict,
        "exp3_summary_pooled": exp3_summary,
        "exp4_correction_tokens_excl_mean_among_corrected": exp4_corr,
    }
    (OUT / "exp4_analysis.json").write_text(json.dumps(analysis, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"analyzed {len(rows)} runs; not_done={analysis['not_done']} censored={analysis['censored']} outliers={outliers}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
