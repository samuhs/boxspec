#!/usr/bin/env python3
"""Recompute every number of boxspec #87 from raw/*.json and the frozen checklists.

Outputs: analysis/runs.csv, analysis/scores.json (per-item scores), analysis/analysis.json.
Standard library only (runs in the Docker image python:3.13-slim).
"""
from __future__ import annotations
import csv, json, random, statistics, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE / "harness"))
from score import score  # noqa: E402

N_BOOT = 10000
SEED = 20261226
METRICS = ["fidelity", "questions_count", "corrections_needed", "tokens_excl_cache_read", "wall_s"]


def mu_of(payload):
    mu = (payload or {}).get("modelUsage") or {}
    g = lambda k: sum(int(v.get(k, 0) or 0) for v in mu.values())
    return {"input": g("inputTokens"), "output": g("outputTokens"),
            "cache_creation": g("cacheCreationInputTokens"), "cache_read": g("cacheReadInputTokens")}


def load_runs():
    rows, scores = [], {}
    for p in sorted((HERE / "raw").glob("*.json")):
        s = json.loads(p.read_text(encoding="utf-8"))
        if s.get("status") != "done":
            rows.append({"run_id": s["run_id"], "status": s.get("status")})
            continue
        files = s.get("files", {})
        doc = files.get(s["doc_path"]) if s.get("doc_path") else None
        pipe = files.get(s["pipeline_path"]) if s.get("pipeline_path") else None
        sc = score(s["scenario"], doc, pipe)
        scores[s["run_id"]] = sc
        rounds = [mu_of(r.get("payload")) for r in s["agent_rounds"]]
        tot = {k: sum(r[k] for r in rounds) for k in ("input", "output", "cache_creation", "cache_read")}
        resp = [mu_of(r.get("payload")) for r in s.get("responder_rounds", [])]
        rows.append({
            "run_id": s["run_id"], "status": "done", "scenario": s["scenario"], "condition": s["condition"],
            "rep": s["rep"], "order": s["order"], "doc_path": s.get("doc_path"), "pipeline_path": s.get("pipeline_path"),
            "satisfied": sc["satisfied"], "total": sc["total"], "fidelity": sc["fidelity"],
            "corrections_needed": sc["total"] - sc["satisfied"],
            "questions_count": s.get("questions_count", 0), "resume_rounds": s.get("resume_rounds", 0),
            "agent_rounds": len(rounds),
            "input_tokens": tot["input"], "output_tokens": tot["output"],
            "cache_creation_input_tokens": tot["cache_creation"], "cache_read_input_tokens": tot["cache_read"],
            "tokens_excl_cache_read": tot["input"] + tot["output"] + tot["cache_creation"],
            "tokens_incl_cache_read": tot["input"] + tot["output"] + tot["cache_creation"] + tot["cache_read"],
            "responder_tokens_excl_cache_read": sum(r["input"] + r["output"] + r["cache_creation"] for r in resp),
            "wall_s": s.get("wall_s"), "hit_max_turns": s.get("hit_max_turns"),
            "prior_attempts": len(s.get("prior_attempts", [])),
        })
    return rows, scores


def pct(xs, q):
    xs = sorted(xs)
    k = (len(xs) - 1) * q
    lo, hi = int(k), min(int(k) + 1, len(xs) - 1)
    return xs[lo] + (xs[hi] - xs[lo]) * (k - lo)


def boot_ci_mean(vals, seed):
    rng = random.Random(seed)
    n = len(vals)
    means = [statistics.fmean(vals[rng.randrange(n)] for _ in range(n)) for _ in range(N_BOOT)]
    return [pct(means, 0.025), pct(means, 0.975)]


def main():
    rows, scores = load_runs()
    done = [r for r in rows if r["status"] == "done"]
    out = {"n_boot": N_BOOT, "seed": SEED, "n_done": len(done), "not_done": [r for r in rows if r["status"] != "done"]}
    by = {(r["scenario"], r["rep"], r["condition"]): r for r in done}
    pairs = sorted({(r["scenario"], r["rep"]) for r in done})
    complete = [p for p in pairs if (p[0], p[1], "A") in by and (p[0], p[1], "C") in by]
    out["n_pairs"] = len(complete)
    out["conditions"] = {}
    for c in ("A", "C"):
        rs = [r for r in done if r["condition"] == c]
        out["conditions"][c] = {"n": len(rs)}
        for m in METRICS + ["tokens_incl_cache_read"]:
            vals = [r[m] for r in rs]
            out["conditions"][c][m] = {"mean": statistics.fmean(vals) if vals else None,
                                       "sd": statistics.stdev(vals) if len(vals) > 1 else None,
                                       "min": min(vals) if vals else None, "max": max(vals) if vals else None,
                                       "ci95": boot_ci_mean(vals, SEED + ord(c) + len(m)) if vals else None}
    out["deltas_C_minus_A"] = {}
    for m in METRICS:
        d = [by[(s, r, "C")][m] - by[(s, r, "A")][m] for s, r in complete]
        out["deltas_C_minus_A"][m] = {"mean": statistics.fmean(d), "ci95": boot_ci_mean(d, SEED + len(m) * 7),
                                      "per_pair": {f"{s}_r{r}": v for (s, r), v in zip(complete, d)}}
    out["by_scenario"] = {}
    for s in sorted({r["scenario"] for r in done}):
        out["by_scenario"][s] = {c: {m: statistics.fmean([r[m] for r in done if r["scenario"] == s and r["condition"] == c])
                                     for m in METRICS} for c in ("A", "C")
                                 if any(r["scenario"] == s and r["condition"] == c for r in done)}
    # per-item pass rates
    out["item_pass_rate"] = {}
    for rid, sc in scores.items():
        scen, cond = rid.rsplit("_", 2)[0], rid.rsplit("_", 2)[1]
        for item, v in sc["items"].items():
            out["item_pass_rate"].setdefault(scen, {}).setdefault(item, {"A": [], "C": []})[cond].append(v)
    for scen in out["item_pass_rate"]:
        for item, d in out["item_pass_rate"][scen].items():
            for c in ("A", "C"):
                d[c] = statistics.fmean(d[c]) if d[c] else None
    fd = out["deltas_C_minus_A"]["fidelity"]
    out["decision"] = {"rule": "positive only if lower bound of 95% paired-bootstrap CI of C-A fidelity > 0",
                       "fidelity_delta_mean": fd["mean"], "ci95": fd["ci95"],
                       "positive": bool(fd["ci95"][0] > 0), "all_18_done": len(done) == 18 and len(complete) == 9}
    ad = HERE / "analysis"
    ad.mkdir(exist_ok=True)
    (ad / "analysis.json").write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (ad / "scores.json").write_text(json.dumps(scores, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    cols = [k for k in done[0].keys()] if done else ["run_id", "status"]
    with open(ad / "runs.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=cols)
        w.writeheader()
        for r in sorted(done, key=lambda r: r["order"]):
            w.writerow(r)
    print(json.dumps({"conditions": {c: {m: out["conditions"][c][m]["mean"] for m in METRICS} for c in ("A", "C")},
                      "deltas": {m: [v["mean"], v["ci95"]] for m, v in out["deltas_C_minus_A"].items()},
                      "decision": out["decision"]}, indent=2))


if __name__ == "__main__":
    main()
