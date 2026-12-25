#!/usr/bin/env python3
"""Aggregate raw run JSONs into runs.csv, summary.csv, and analysis.json with bootstrap 95% CIs.

Empirically verified Claude Code 2.1.358 telemetry semantics:
- payload.usage is incremental per CLI invocation and counts ONLY the parent agent (excludes subagents).
- payload.modelUsage includes BOTH parent AND subagents, and is CUMULATIVE across --resume rounds
  of the same session (verified empirically via R1/R2 resume check: costUSD matches cumulative tokens).
Therefore:
- For agent_rounds (single resumed session), primary metrics use the LAST valid round's modelUsage.
- For responder_rounds (separate independent sessions), metrics are SUMMED across rounds.
"""
from __future__ import annotations

import csv
import json
import math
import random
import statistics
import os
from datetime import datetime
from pathlib import Path
from typing import Any

ROOT = Path(os.environ.get("BOXSPEC_EXP_ROOT", Path(__file__).resolve().parent.parent))
RESULTS_DIR = ROOT / "results"
RAW_DIR = RESULTS_DIR / "raw"
SEED = 20261224
BOOT_N = 10000

# Frozen per-comparison seeds. The pilot originally used
# SEED + abs(hash((scope, pair, metric))) % 10000 under PYTHONHASHSEED=0.
# Python hash() is salted per process, so the offsets are stored here and
# `python analyze.py` reprints the published CIs without PYTHONHASHSEED.
BOOTSTRAP_SEEDS = {
    ("superpowers", "C_minus_B", "total_tokens_excl_cache_read"): 20264186,
    ("superpowers", "C_minus_B", "total_tokens_incl_cache_read"): 20268121,
    ("superpowers", "C_minus_B", "questions_count"): 20268408,
    ("superpowers", "C_minus_B", "num_turns"): 20267003,
    ("superpowers", "C_minus_B", "duration_min"): 20261804,
    ("superpowers", "C_minus_B", "wall_duration_min"): 20267389,
    ("superpowers", "C_minus_B", "tests_passed"): 20266992,
    ("superpowers", "C_minus_B", "fidelity_score"): 20263768,
    ("superpowers", "C_minus_A", "total_tokens_excl_cache_read"): 20262581,
    ("superpowers", "C_minus_A", "total_tokens_incl_cache_read"): 20268449,
    ("superpowers", "C_minus_A", "questions_count"): 20267577,
    ("superpowers", "C_minus_A", "num_turns"): 20264300,
    ("superpowers", "C_minus_A", "duration_min"): 20268138,
    ("superpowers", "C_minus_A", "wall_duration_min"): 20270681,
    ("superpowers", "C_minus_A", "tests_passed"): 20269578,
    ("superpowers", "C_minus_A", "fidelity_score"): 20264674,
    ("pstack", "C_minus_B", "total_tokens_excl_cache_read"): 20261707,
    ("pstack", "C_minus_B", "total_tokens_incl_cache_read"): 20262498,
    ("pstack", "C_minus_B", "questions_count"): 20267485,
    ("pstack", "C_minus_B", "num_turns"): 20268890,
    ("pstack", "C_minus_B", "duration_min"): 20269975,
    ("pstack", "C_minus_B", "wall_duration_min"): 20268504,
    ("pstack", "C_minus_B", "tests_passed"): 20263627,
    ("pstack", "C_minus_B", "fidelity_score"): 20266851,
    ("pstack", "C_minus_A", "total_tokens_excl_cache_read"): 20270027,
    ("pstack", "C_minus_A", "total_tokens_incl_cache_read"): 20271003,
    ("pstack", "C_minus_A", "questions_count"): 20270131,
    ("pstack", "C_minus_A", "num_turns"): 20265551,
    ("pstack", "C_minus_A", "duration_min"): 20270352,
    ("pstack", "C_minus_A", "wall_duration_min"): 20268127,
    ("pstack", "C_minus_A", "tests_passed"): 20264004,
    ("pstack", "C_minus_A", "fidelity_score"): 20267228,
    ("aihero", "C_minus_B", "total_tokens_excl_cache_read"): 20269045,
    ("aihero", "C_minus_B", "total_tokens_incl_cache_read"): 20266437,
    ("aihero", "C_minus_B", "questions_count"): 20263267,
    ("aihero", "C_minus_B", "num_turns"): 20268687,
    ("aihero", "C_minus_B", "duration_min"): 20263488,
    ("aihero", "C_minus_B", "wall_duration_min"): 20264991,
    ("aihero", "C_minus_B", "tests_passed"): 20267140,
    ("aihero", "C_minus_B", "fidelity_score"): 20270364,
    ("aihero", "C_minus_A", "total_tokens_excl_cache_read"): 20269422,
    ("aihero", "C_minus_A", "total_tokens_incl_cache_read"): 20266060,
    ("aihero", "C_minus_A", "questions_count"): 20263644,
    ("aihero", "C_minus_A", "num_turns"): 20270209,
    ("aihero", "C_minus_A", "duration_min"): 20263865,
    ("aihero", "C_minus_A", "wall_duration_min"): 20269450,
    ("aihero", "C_minus_A", "tests_passed"): 20267517,
    ("aihero", "C_minus_A", "fidelity_score"): 20270741,
    ("POOLED", "C_minus_B", "total_tokens_excl_cache_read"): 20265360,
    ("POOLED", "C_minus_B", "total_tokens_incl_cache_read"): 20265670,
    ("POOLED", "C_minus_B", "questions_count"): 20262926,
    ("POOLED", "C_minus_B", "num_turns"): 20261521,
    ("POOLED", "C_minus_B", "duration_min"): 20270917,
    ("POOLED", "C_minus_B", "wall_duration_min"): 20265332,
    ("POOLED", "C_minus_B", "tests_passed"): 20269974,
    ("POOLED", "C_minus_B", "fidelity_score"): 20270023,
    ("POOLED", "C_minus_A", "total_tokens_excl_cache_read"): 20269081,
    ("POOLED", "C_minus_A", "total_tokens_incl_cache_read"): 20263226,
    ("POOLED", "C_minus_A", "questions_count"): 20263303,
    ("POOLED", "C_minus_A", "num_turns"): 20261898,
    ("POOLED", "C_minus_A", "duration_min"): 20266699,
    ("POOLED", "C_minus_A", "wall_duration_min"): 20262284,
    ("POOLED", "C_minus_A", "tests_passed"): 20262097,
    ("POOLED", "C_minus_A", "fidelity_score"): 20268873,
}


def mean_sd_minmax(vals: list[float]) -> dict[str, float]:
    if not vals:
        return {"n": 0, "mean": math.nan, "sd": math.nan, "min": math.nan, "max": math.nan}
    return {
        "n": len(vals),
        "mean": statistics.mean(vals),
        "sd": statistics.stdev(vals) if len(vals) >= 2 else 0.0,
        "min": min(vals),
        "max": max(vals),
    }


def bootstrap_diff_ci(x: list[float], y: list[float], n_boot: int = BOOT_N, seed: int = SEED) -> dict[str, float]:
    if not x or not y:
        return {"diff": math.nan, "ci_low": math.nan, "ci_high": math.nan}
    rng = random.Random(seed)
    obs = statistics.mean(x) - statistics.mean(y)
    nx, ny = len(x), len(y)
    diffs = sorted(
        statistics.mean([x[rng.randrange(nx)] for _ in range(nx)])
        - statistics.mean([y[rng.randrange(ny)] for _ in range(ny)])
        for _ in range(n_boot)
    )
    return {"diff": obs, "ci_low": diffs[int(0.025 * n_boot)], "ci_high": diffs[int(0.975 * n_boot)]}


def extract_agent_metrics(rounds: list[dict[str, Any]]) -> dict[str, Any]:
    """Extract cumulative modelUsage from the last round with payload, plus summed parent/turns/time."""
    in_tok = out_tok = cc_tok = cr_tok = think_tok = 0
    parent_in = parent_out = parent_cc = parent_cr = 0
    turns = dur_ms = dur_api_ms = sub_spawned = 0
    cost = 0.0
    models: set[str] = set()
    last_mu_payload: dict[str, Any] | None = None

    for ar in rounds:
        p = ar.get("payload") or {}
        if not p:
            continue
        if p.get("modelUsage"):
            last_mu_payload = p
        u = p.get("usage") or {}
        parent_in += int(u.get("input_tokens", 0) or 0)
        parent_out += int(u.get("output_tokens", 0) or 0)
        parent_cc += int(u.get("cache_creation_input_tokens", 0) or 0)
        parent_cr += int(u.get("cache_read_input_tokens", 0) or 0)
        turns += int(p.get("num_turns", 0) or 0)
        dur_ms += int(p.get("duration_ms", 0) or 0)
        dur_api_ms += int(p.get("duration_api_ms", 0) or 0)
        ss = p.get("subagent_stats") or {}
        sub_spawned += int(ss.get("spawned", 0) or 0)

    if last_mu_payload is not None:
        mu = last_mu_payload.get("modelUsage") or {}
        for mname, md in mu.items():
            models.add(mname)
            in_tok += int(md.get("inputTokens", 0) or 0)
            out_tok += int(md.get("outputTokens", 0) or 0)
            cc_tok += int(md.get("cacheCreationInputTokens", 0) or 0)
            cr_tok += int(md.get("cacheReadInputTokens", 0) or 0)
            think_tok += int(md.get("thinkingTokens", 0) or 0)
            cost += float(md.get("costUSD", 0.0) or 0.0)
    else:
        in_tok, out_tok, cc_tok, cr_tok = parent_in, parent_out, parent_cc, parent_cr

    return {
        "input_tokens": in_tok,
        "output_tokens": out_tok,
        "cache_creation_input_tokens": cc_tok,
        "cache_read_input_tokens": cr_tok,
        "thinking_tokens": think_tok,
        "total_excl_cache_read": in_tok + out_tok + cc_tok,
        "total_incl_cache_read": in_tok + out_tok + cc_tok + cr_tok,
        "parent_total_excl_cache_read": parent_in + parent_out + parent_cc,
        "parent_total_incl_cache_read": parent_in + parent_out + parent_cc + parent_cr,
        "num_turns": turns,
        "duration_ms": dur_ms,
        "duration_api_ms": dur_api_ms,
        "subagents_spawned": sub_spawned,
        "total_cost_usd": cost,
        "models_used": sorted(models),
    }


def extract_responder_metrics(rounds: list[dict[str, Any]]) -> dict[str, Any]:
    """Responder calls are independent sessions, so sum modelUsage across rounds."""
    in_tok = out_tok = cc_tok = cr_tok = 0
    cost = 0.0
    for rr in rounds:
        p = rr.get("payload") or {}
        mu = p.get("modelUsage") or {}
        if mu:
            for md in mu.values():
                in_tok += int(md.get("inputTokens", 0) or 0)
                out_tok += int(md.get("outputTokens", 0) or 0)
                cc_tok += int(md.get("cacheCreationInputTokens", 0) or 0)
                cr_tok += int(md.get("cacheReadInputTokens", 0) or 0)
                cost += float(md.get("costUSD", 0.0) or 0.0)
    return {
        "total_excl_cache_read": in_tok + out_tok + cc_tok,
        "total_incl_cache_read": in_tok + out_tok + cc_tok + cr_tok,
        "total_cost_usd": cost,
    }


def main() -> int:
    rows: list[dict[str, Any]] = []
    for f in sorted(RAW_DIR.glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        if d.get("input") not in {"A", "B", "C"}:
            continue
        u = extract_agent_metrics(d.get("agent_rounds", []))
        ru = extract_responder_metrics(d.get("responder_rounds", []))
        acc = d["acceptance_summary"]
        try:
            wall_ms = (datetime.fromisoformat(d["finished_at"]) - datetime.fromisoformat(d["started_at"])).total_seconds() * 1000.0
        except Exception:
            wall_ms = u["duration_ms"]
        rows.append({
            "run_id": d["run_id"],
            "order": d["order"],
            "flow": d["flow"],
            "input": d["input"],
            "rep": d["rep"],
            "model": d["model"],
            "concurrent": bool(d.get("concurrent", False)),
            "models_used": ";".join(u["models_used"]),
            "subagents_spawned": u["subagents_spawned"],
            "input_tokens": u["input_tokens"],
            "output_tokens": u["output_tokens"],
            "cache_creation_input_tokens": u["cache_creation_input_tokens"],
            "cache_read_input_tokens": u["cache_read_input_tokens"],
            "thinking_tokens": u["thinking_tokens"],
            "total_tokens_excl_cache_read": u["total_excl_cache_read"],
            "total_tokens_incl_cache_read": u["total_incl_cache_read"],
            "parent_only_tokens_excl_cache_read": u["parent_total_excl_cache_read"],
            "parent_only_tokens_incl_cache_read": u["parent_total_incl_cache_read"],
            "num_turns": u["num_turns"],
            "duration_ms": u["duration_ms"],
            "duration_api_ms": u["duration_api_ms"],
            "wall_duration_min": round(wall_ms / 60000.0, 3),
            "duration_min": round(u["duration_api_ms"] / 60000.0, 3),
            "total_cost_usd_notional": round(u["total_cost_usd"], 6),
            "questions_count": d["questions_count"],
            "resume_rounds": d["resume_rounds"],
            "responder_tokens_excl_cache_read": ru["total_excl_cache_read"],
            "responder_tokens_incl_cache_read": ru["total_incl_cache_read"],
            "responder_cost_usd_notional": round(ru["total_cost_usd"], 6),
            "startup_ok": acc["startup_ok"],
            "tests_passed": acc["passed"],
            "tests_total": acc["total"],
            "fidelity_score": acc["score"],
            "is_error": d["is_error"],
            "hit_max_turns": d["hit_max_turns"],
            "hit_timeout": d["hit_timeout"],
            "rate_limited_events": d.get("rate_limited_events", 0),
        })
    rows.sort(key=lambda r: (r["flow"], r["input"], r["rep"]))

    runs_csv = RESULTS_DIR / "runs.csv"
    if rows:
        with open(runs_csv, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)

    metrics = [
        "total_tokens_excl_cache_read", "total_tokens_incl_cache_read",
        "parent_only_tokens_excl_cache_read",
        "input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens",
        "thinking_tokens", "subagents_spawned", "num_turns", "duration_min", "wall_duration_min",
        "questions_count", "tests_passed", "fidelity_score", "total_cost_usd_notional",
    ]
    summary_rows = []
    for scope in ["superpowers", "pstack", "aihero", "POOLED"]:
        for inp in ["A", "B", "C"]:
            subset = [r for r in rows if (scope == "POOLED" or r["flow"] == scope) and r["input"] == inp]
            sr: dict[str, Any] = {"scope": scope, "input": inp, "n": len(subset)}
            for m in metrics:
                st = mean_sd_minmax([float(r[m]) for r in subset])
                sr[f"{m}_mean"] = round(st["mean"], 4) if not math.isnan(st["mean"]) else ""
                sr[f"{m}_sd"] = round(st["sd"], 4) if not math.isnan(st["sd"]) else ""
                sr[f"{m}_min"] = round(st["min"], 4) if not math.isnan(st["min"]) else ""
                sr[f"{m}_max"] = round(st["max"], 4) if not math.isnan(st["max"]) else ""
            summary_rows.append(sr)

    sum_csv = RESULTS_DIR / "summary.csv"
    if summary_rows:
        with open(sum_csv, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(summary_rows[0].keys()))
            w.writeheader()
            w.writerows(summary_rows)

    comparisons: dict[str, Any] = {}
    diff_metrics = [
        "total_tokens_excl_cache_read", "total_tokens_incl_cache_read",
        "questions_count", "num_turns", "duration_min", "wall_duration_min", "tests_passed", "fidelity_score",
    ]
    for scope in ["superpowers", "pstack", "aihero", "POOLED"]:
        comp_scope: dict[str, Any] = {}
        for pair_name, x_in, y_in in [("C_minus_B", "C", "B"), ("C_minus_A", "C", "A")]:
            xs = [r for r in rows if (scope == "POOLED" or r["flow"] == scope) and r["input"] == x_in]
            ys = [r for r in rows if (scope == "POOLED" or r["flow"] == scope) and r["input"] == y_in]
            pair_res: dict[str, Any] = {"n_x": len(xs), "n_y": len(ys)}
            for m in diff_metrics:
                pair_res[m] = bootstrap_diff_ci(
                    [float(r[m]) for r in xs],
                    [float(r[m]) for r in ys],
                    seed=BOOTSTRAP_SEEDS[(scope, pair_name, m)],
                )
            comp_scope[pair_name] = pair_res
        cb = comp_scope["C_minus_B"]
        tok_lower = (not math.isnan(cb["total_tokens_excl_cache_read"]["diff"])) and cb["total_tokens_excl_cache_read"]["diff"] < 0
        fid_noninf = (not math.isnan(cb["tests_passed"]["diff"])) and cb["tests_passed"]["diff"] >= -1.0
        comp_scope["criterion_C_wins_vs_B"] = bool(tok_lower and fid_noninf)
        comp_scope["tok_excl_lower_than_B"] = bool(tok_lower)
        comp_scope["fidelity_noninferior_vs_B"] = bool(fid_noninf)
        comparisons[scope] = comp_scope

    analysis = {"total_runs": len(rows), "bootstrap_resamples": BOOT_N, "seed": SEED, "comparisons": comparisons, "summary_rows": summary_rows}
    (RESULTS_DIR / "analysis.json").write_text(json.dumps(analysis, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Analyzed {len(rows)} runs -> {runs_csv}, {sum_csv}, analysis.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
