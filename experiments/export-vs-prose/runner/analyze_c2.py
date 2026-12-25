#!/usr/bin/env python3
"""Analyze Experiment 2 (C2 vs reused B and C runs) with deterministic SHA-256 bootstrap seeding."""
from __future__ import annotations

import csv
import hashlib
import json
import math
import os
import random
import statistics
import sys
from datetime import datetime
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent))
from analyze import extract_agent_metrics, extract_responder_metrics, mean_sd_minmax

ROOT = Path(os.environ.get("BOXSPEC_EXP_ROOT", Path(__file__).resolve().parent.parent))
RESULTS_DIR = ROOT / "results"
RAW_DIR = RESULTS_DIR / "raw"
SEED = 20261224
BOOT_N = 10000
TARGET_INPUTS = ["B", "C", "C2"]
FLOWS = ["superpowers", "pstack", "aihero"]


def det_seed(scope: str, pair_name: str, metric: str) -> int:
    h = hashlib.sha256(f"{SEED}|{scope}|{pair_name}|{metric}".encode("utf-8")).digest()
    return SEED + int.from_bytes(h[:8], "big") % 1000000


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


def evaluate_pair(rows: list[dict[str, Any]], scope: str, x_in: str, y_in: str, pair_name: str, diff_metrics: list[str]) -> dict[str, Any]:
    xs = [r for r in rows if (scope == "POOLED" or r["flow"] == scope) and r["input"] == x_in]
    ys = [r for r in rows if (scope == "POOLED" or r["flow"] == scope) and r["input"] == y_in]
    pair_res: dict[str, Any] = {"n_x": len(xs), "n_y": len(ys)}
    for m in diff_metrics:
        pair_res[m] = bootstrap_diff_ci(
            [float(r[m]) for r in xs],
            [float(r[m]) for r in ys],
            seed=det_seed(scope, pair_name, m),
        )
    return pair_res


def main() -> int:
    rows: list[dict[str, Any]] = []
    for f in sorted(RAW_DIR.glob("*.json")):
        d = json.loads(f.read_text(encoding="utf-8"))
        if d.get("input") not in TARGET_INPUTS:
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

    runs_csv = RESULTS_DIR / "c2_runs.csv"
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
    for scope in FLOWS + ["POOLED"]:
        for inp in TARGET_INPUTS:
            subset = [r for r in rows if (scope == "POOLED" or r["flow"] == scope) and r["input"] == inp]
            sr: dict[str, Any] = {"scope": scope, "input": inp, "n": len(subset)}
            for m in metrics:
                st = mean_sd_minmax([float(r[m]) for r in subset])
                sr[f"{m}_mean"] = round(st["mean"], 4) if not math.isnan(st["mean"]) else ""
                sr[f"{m}_sd"] = round(st["sd"], 4) if not math.isnan(st["sd"]) else ""
                sr[f"{m}_min"] = round(st["min"], 4) if not math.isnan(st["min"]) else ""
                sr[f"{m}_max"] = round(st["max"], 4) if not math.isnan(st["max"]) else ""
            summary_rows.append(sr)

    sum_csv = RESULTS_DIR / "c2_summary.csv"
    if summary_rows:
        with open(sum_csv, "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(summary_rows[0].keys()))
            w.writeheader()
            w.writerows(summary_rows)

    diff_metrics = [
        "total_tokens_excl_cache_read", "total_tokens_incl_cache_read",
        "questions_count", "num_turns", "duration_min", "wall_duration_min", "tests_passed", "fidelity_score",
    ]
    comparisons: dict[str, Any] = {}
    for scope in FLOWS + ["POOLED"]:
        comp_scope: dict[str, Any] = {}
        for pair_name, x_in, y_in in [("C2_minus_B", "C2", "B"), ("C2_minus_C", "C2", "C")]:
            comp_scope[pair_name] = evaluate_pair(rows, scope, x_in, y_in, pair_name, diff_metrics)
        c2b = comp_scope["C2_minus_B"]
        tok_lower = (not math.isnan(c2b["total_tokens_excl_cache_read"]["diff"])) and c2b["total_tokens_excl_cache_read"]["diff"] < 0
        tok_ci_excl0 = (not math.isnan(c2b["total_tokens_excl_cache_read"]["ci_high"])) and c2b["total_tokens_excl_cache_read"]["ci_high"] < 0
        q_le = (not math.isnan(c2b["questions_count"]["diff"])) and c2b["questions_count"]["diff"] <= 0
        fid_noninf = (not math.isnan(c2b["tests_passed"]["diff"])) and c2b["tests_passed"]["diff"] >= -1.0
        comp_scope["tok_excl_lower_than_B"] = bool(tok_lower)
        comp_scope["tok_excl_ci_excludes_zero_favor_C2"] = bool(tok_ci_excl0)
        comp_scope["questions_le_B"] = bool(q_le)
        comp_scope["fidelity_noninferior_vs_B"] = bool(fid_noninf)
        comp_scope["criterion_C2_wins_vs_B_literal"] = bool(tok_lower and q_le and fid_noninf)
        comp_scope["criterion_C2_wins_vs_B_ci"] = bool(tok_ci_excl0 and q_le and fid_noninf)
        comparisons[scope] = comp_scope

    # Post-hoc sensitivity excluding pstack_B_r3
    rows_no_outlier = [r for r in rows if r["run_id"] != "pstack_B_r3"]
    sensitivity = {
        "note": "Post-hoc sensitivity excluding outlier pstack_B_r3 (369,310 tokens, 5 questions, resume)",
        "POOLED_C2_minus_B": evaluate_pair(rows_no_outlier, "POOLED", "C2", "B", "C2_minus_B_no_outlier", diff_metrics),
        "pstack_C2_minus_B": evaluate_pair(rows_no_outlier, "pstack", "C2", "B", "C2_minus_B_no_outlier", diff_metrics),
    }

    # Medians
    medians = {
        inp: {
            "total_tokens_excl_cache_read": statistics.median([float(r["total_tokens_excl_cache_read"]) for r in rows if r["input"] == inp]),
            "total_tokens_incl_cache_read": statistics.median([float(r["total_tokens_incl_cache_read"]) for r in rows if r["input"] == inp]),
            "questions_count": statistics.median([float(r["questions_count"]) for r in rows if r["input"] == inp]),
            "tests_passed": statistics.median([float(r["tests_passed"]) for r in rows if r["input"] == inp]),
        }
        for inp in TARGET_INPUTS
        if any(r["input"] == inp for r in rows)
    }

    # Per-test failure breakdown
    acc_dir = RESULTS_DIR / "acceptance"
    failures_by_input: dict[str, dict[str, int]] = {}
    for r in rows:
        inp = r["input"]
        ap = acc_dir / f"{r['run_id']}.json"
        if not ap.exists():
            continue
        ad = json.loads(ap.read_text(encoding="utf-8"))
        for t in ad.get("tests", []):
            if not t.get("passed", True):
                tid = t.get("id") or t.get("name") or "unknown"
                failures_by_input.setdefault(inp, {})
                failures_by_input[inp][tid] = failures_by_input[inp].get(tid, 0) + 1

    analysis = {
        "total_runs": len(rows),
        "bootstrap_resamples": BOOT_N,
        "seed": SEED,
        "seed_method": "sha256(f'{SEED}|{scope}|{pair_name}|{metric}')",
        "medians": medians,
        "comparisons": comparisons,
        "sensitivity_no_pstack_B_r3": sensitivity,
        "failures_by_input": failures_by_input,
        "summary_rows": summary_rows,
    }
    out_json = RESULTS_DIR / "c2_analysis.json"
    out_json.write_text(json.dumps(analysis, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Analyzed {len(rows)} runs (B/C/C2) -> {runs_csv}, {sum_csv}, {out_json}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
