#!/usr/bin/env python3
"""Experiment 5 (C3 = real agent-compact exporter output, PR #70) runner.

Adapted from exp4_warm_cache/run_exp4.py (same first pass as runner/run_parallel.py,
immediate Exp3 correction protocol in the same session). Differences: input C3,
outputs under exp5_c3_real_exporter/, and port slots disjoint from exp4 (which runs concurrently).

For each scheduled run, on the same worker and without interruption:
  1. fresh first pass, identical to runner/run_parallel.py (same prompt, responder, limits, ports);
  2. score with the frozen 15-test acceptance suite;
  3. if < 15/15, immediately run Exp3's correction protocol in the same session (--resume),
     standardized feedback from feedback_mapping.json, at most 5 rounds, rescoring after each round.

All outputs go under exp5_c3_real_exporter/. Existing runs/, claude-configs-runs/ and exp4_warm_cache/ are never written.
State per run: raw/<run_id>.json (resumable only between runs; an interrupted run is redone from scratch
in a fresh attempt directory and recorded).
Exit code 75 = stopped on usage/rate limit.
"""
from __future__ import annotations

import argparse
import json
import os
import queue
import shutil
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(os.environ.get("BOXSPEC_EXP_ROOT", Path(__file__).resolve().parent.parent))  # experiments/export-vs-prose
sys.path.insert(0, str(ROOT / "runner"))
import run_parallel as rp  # noqa: E402

EXP4 = ROOT / "exp5_c3_real_exporter"
RAW4 = EXP4 / "raw"
ACC4 = EXP4 / "acceptance"
LOGS4 = EXP4 / "logs"
RUNS4 = EXP4 / "runs"
CFG4 = EXP4 / "claude-configs-runs"
ATTEMPTS4 = EXP4 / "attempts"
rp.RESULTS_DIR = LOGS4  # rate_limits.log goes to exp5 logs, not to results/

MODEL = "claude-opus-5-6"
MAX_TURNS = 60
WALL_TIMEOUT_S = 1800
MAX_RESPONDER_ROUNDS = 5
MAX_CORRECTION_ROUNDS = 5

STATE_LOCK = threading.Lock()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def log(msg: str) -> None:
    rp.log("[exp5] " + msg)


def mu_totals(mu: dict[str, Any]) -> dict[str, int]:
    g = lambda k: sum(int(v.get(k, 0) or 0) for v in mu.values())
    return {"input_tokens": g("inputTokens"), "output_tokens": g("outputTokens"),
            "cache_creation_input_tokens": g("cacheCreationInputTokens"), "cache_read_input_tokens": g("cacheReadInputTokens")}


def make_isolated_config(flow: str, name: str) -> Path:
    """Same copy as run_parallel.make_isolated_config, but into exp5 and never deleting an existing dir."""
    src = rp.CONFIGS_DIR / flow
    dst = CFG4 / name
    if dst.exists():
        raise RuntimeError(f"config dir already exists, refusing to overwrite: {dst}")
    dst.mkdir(parents=True, exist_ok=False)
    for item in ("settings.json", "remote-settings.json", "policy-limits.json", "plugins"):
        sp = src / item
        if not sp.exists():
            continue
        dp = dst / item
        if sp.is_dir():
            shutil.copytree(sp, dp, symlinks=False)
        else:
            shutil.copy2(sp, dp)
    ip_path = dst / "plugins" / "installed_plugins.json"
    if ip_path.exists():
        txt = ip_path.read_text(encoding="utf-8").replace(str(src), str(dst))
        ip_path.write_text(txt, encoding="utf-8")
    return dst


def init_empty_repo(repo_dir: Path) -> None:
    if repo_dir.exists():
        raise RuntimeError(f"workspace already exists, refusing to overwrite: {repo_dir}")
    repo_dir.mkdir(parents=True, exist_ok=False)
    subprocess.run(["git", "init", "-q"], cwd=str(repo_dir), check=True)
    subprocess.run(["git", "config", "user.name", "BoxSpec Experiment"], cwd=str(repo_dir), check=True)
    subprocess.run(["git", "config", "user.email", "exp@local"], cwd=str(repo_dir), check=True)


def run_acceptance(repo_dir: Path, out_path: Path, log_dir: Path, ports: dict[str, int]) -> dict[str, Any]:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    for p in (ports["orders"], ports["stock"]):
        subprocess.run(["fuser", "-k", f"{p}/tcp"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        proc = subprocess.run(
            [str(rp.ACCEPTANCE_PYTHON), str(rp.ACCEPTANCE_PY), str(repo_dir),
             "--out", str(out_path), "--log-dir", str(log_dir),
             "--orders-port", str(ports["orders"]), "--stock-port", str(ports["stock"]),
             "--mock-port", str(ports["mock"]), "--dead-port", str(ports["dead"])],
            capture_output=True, text=True, timeout=180,
        )
        if out_path.exists():
            return json.loads(out_path.read_text(encoding="utf-8"))
        return {"startup_ok": False, "harness_error": True, "startup_detail": f"acc rc={proc.returncode} err={proc.stderr[-300:]}", "passed": 0, "total": 15, "tests": []}
    except Exception as e:
        return {"startup_ok": False, "harness_error": True, "startup_detail": repr(e), "passed": 0, "total": 15, "tests": []}


def failing_ids(acc: dict[str, Any]) -> list[str]:
    return sorted(t["id"] for t in acc.get("tests", []) if not t.get("passed"))


def build_feedback(failing: list[str], mapping: dict[str, Any]) -> str:
    bullets = "\n".join(f"- {mapping['tests'][t]['feedback']}" for t in sorted(failing))
    return f"{mapping['preamble']}\n{bullets}\n{mapping['postamble']}"


def call_responder(name: str, agent_text: str, spec_text: str, token: str, tmp_dir: Path):
    """Same responder prompt as run_parallel.call_responder, with config under exp5."""
    cfg = CFG4 / f"{name}_responder"
    cfg.mkdir(parents=True, exist_ok=True)
    prompt = (
        "You are an automated specification responder for a controlled coding benchmark.\n"
        "Read the agent's final message below and decide whether the agent stopped BEFORE completing the implementation "
        "to ask the user one or more clarifying/blocking questions that require an answer to proceed.\n"
        "Ignore polite closing offers like 'Let me know if you need anything else' or rhetorical questions after a finished implementation.\n"
        "If needs_answer is true, answer EVERY question strictly using ONLY the SPECIFICATION block below. "
        "Do NOT invent any details not written in the SPECIFICATION. For anything not specified there, write exactly: "
        "'não especificado, decida você'. Keep your answer concise and direct in Portuguese, and instruct the agent to finish implementing and testing.\n"
        "Respond with ONLY a single JSON object (no markdown fences): "
        '{"needs_answer": true/false, "question_count": <int>, "answer": "<string>"}\n\n'
        "=== SPECIFICATION ===\n"
        f"{spec_text}\n\n"
        "=== AGENT FINAL MESSAGE ===\n"
        f"{agent_text[-4000:]}\n"
    )
    payload, _, _, rc, stdout, stderr = rp.call_claude(
        key=f"exp5:{name}:responder", prompt=prompt, cwd=tmp_dir, config_dir=cfg,
        token=token, ports=None, resume_id=None, max_turns=1, timeout_s=120,
    )
    if rp.is_rate_limited(payload, stderr, stdout):
        res_txt = rp.redact(str(payload.get("result", ""))[:300]) if payload else ""
        rp.trigger_global_stop(f"exp5:{name}", f"responder rc={rc} status={payload.get('api_error_status') if payload else None} result={res_txt!r} err={rp.redact(stderr[:200])!r}")
    parsed: dict[str, Any] = {"needs_answer": False, "question_count": 0, "answer": ""}
    import re
    if payload and not payload.get("is_error"):
        raw_res = str(payload.get("result", "")).strip()
        raw_res = re.sub(r"^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$", "", raw_res, flags=re.IGNORECASE).strip()
        try:
            obj = json.loads(raw_res)
        except Exception:
            m = re.search(r"\{[\s\S]*\}", raw_res)
            obj = None
            if m:
                try:
                    obj = json.loads(m.group(0))
                except Exception:
                    obj = None
        if isinstance(obj, dict):
            parsed["needs_answer"] = bool(obj.get("needs_answer", False))
            parsed["question_count"] = int(obj.get("question_count", 0) or 0)
            parsed["answer"] = str(obj.get("answer", "")).strip()
    return parsed, payload


def save_state(state: dict[str, Any]) -> None:
    RAW4.mkdir(parents=True, exist_ok=True)
    p = RAW4 / f"{state['run_id']}.json"
    tmp = p.with_suffix(".tmp")
    with STATE_LOCK:
        tmp.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        tmp.replace(p)


def archive_attempt(run_id: str, name: str, reason: str) -> None:
    """Move an incomplete/failed attempt aside (never delete) so the run can be redone in fresh dirs."""
    dst = ATTEMPTS4 / f"{name}__{reason}__{datetime.now().strftime('%H%M%S')}"
    dst.mkdir(parents=True, exist_ok=True)
    for src in (RUNS4 / name, CFG4 / name, CFG4 / f"{name}_responder", RAW4 / f"{run_id}.json"):
        if src.exists():
            shutil.move(str(src), str(dst / src.name))
    for src in list(ACC4.glob(f"{name}*")):
        shutil.move(str(src), str(dst / src.name))


def execute(item: dict[str, Any], worker_id: int, ports: dict[str, int], token: str, mapping: dict[str, Any]) -> str:
    run_id, flow, inp = item["run_id"], item["flow"], item["input"]
    state_path = RAW4 / f"{run_id}.json"
    prior_attempts: list[dict[str, Any]] = []
    retry_rec = ATTEMPTS4 / f"{run_id}__retry_record.json"
    if state_path.exists():
        st = json.loads(state_path.read_text(encoding="utf-8"))
        if st.get("status") == "done":
            log(f"[W{worker_id} SKIP] {run_id} done")
            return "skipped"
        prior_attempts = st.get("prior_attempts", []) + [{"name": st.get("attempt_name"), "reason": "interrupted_or_incomplete", "status": st.get("status")}]
        archive_attempt(run_id, st.get("attempt_name", run_id), "interrupted")
    elif retry_rec.exists():
        prior_attempts = json.loads(retry_rec.read_text(encoding="utf-8")).get("prior_attempts", [])
    if rp.STOP_EVENT.is_set():
        return "stopped"

    attempt_no = len(prior_attempts) + 1
    name = run_id if attempt_no == 1 else f"{run_id}__a{attempt_no}"
    while (RUNS4 / name).exists() or (CFG4 / name).exists():
        attempt_no += 1
        name = f"{run_id}__a{attempt_no}"

    log(f"[W{worker_id} START] #{item['order']:02d} {run_id} attempt={name} ports={ports['orders']}/{ports['stock']}")
    repo_dir = RUNS4 / name
    config_dir = make_isolated_config(flow, name)
    responder_tmp = LOGS4 / f"resp_cwd_{name}"
    responder_tmp.mkdir(parents=True, exist_ok=True)
    spec_text = (rp.INPUTS_DIR / f"{inp}.md").read_text(encoding="utf-8")
    current_prompt = rp.build_prompt(inp)
    init_empty_repo(repo_dir)

    state: dict[str, Any] = {
        "run_id": run_id, "attempt_name": name, "order": item["order"], "flow": flow, "input": inp, "rep": item["rep"],
        "model": MODEL, "worker_id": worker_id, "ports": ports, "prior_attempts": prior_attempts,
        "started_at": now_iso(), "status": "first_pass",
        "agent_rounds": [], "responder_rounds": [], "questions_count": 0, "resume_rounds": 0,
        "corrections": [],
    }
    save_state(state)
    t_start = time.monotonic()

    questions_count = 0
    resume_rounds = 0
    hit_timeout = hit_max_turns = is_error = False
    session_id: str | None = None

    def interrupted(reason: str) -> str:
        state["status"] = reason
        save_state(state)
        return reason

    for round_idx in range(MAX_RESPONDER_ROUNDS + 1):
        if rp.STOP_EVENT.is_set():
            return interrupted("stopped")
        payload, rt_timeout, aborted, rc, stdout, stderr = rp.call_claude(
            key=f"exp5:{run_id}:r{round_idx}", prompt=current_prompt, cwd=repo_dir, config_dir=config_dir,
            token=token, ports=ports, resume_id=session_id if round_idx > 0 else None,
        )
        if not rt_timeout and rp.is_rate_limited(payload, stderr, stdout):
            res_txt = rp.redact(str(payload.get("result", ""))[:300]) if payload else ""
            rp.trigger_global_stop(f"exp5:{run_id}", f"first_pass round={round_idx} rc={rc} status={payload.get('api_error_status') if payload else None} result={res_txt!r} err={rp.redact(stderr[:200])!r}")
            return interrupted("rate_limited")
        if aborted or rp.STOP_EVENT.is_set():
            return interrupted("stopped")
        state["agent_rounds"].append({
            "round": round_idx, "timestamp": now_iso(), "hit_timeout": rt_timeout, "returncode": rc, "payload": payload,
            "stderr_tail": rp.redact(stderr[-600:]) if stderr else "",
            "stdout_tail": rp.redact(stdout[-600:]) if payload is None else "",
        })
        save_state(state)
        if rt_timeout:
            hit_timeout = True
            is_error = True
            break
        if payload is None:
            is_error = True
            break
        session_id = payload.get("session_id") or session_id
        subtype = str(payload.get("subtype", ""))
        if subtype == "error_max_turns" or payload.get("terminal_reason") == "max_turns":
            hit_max_turns = True
        if payload.get("is_error") and not hit_max_turns:
            is_error = True
            break
        if hit_max_turns or round_idx >= MAX_RESPONDER_ROUNDS:
            break
        agent_text = str(payload.get("result", "") or "")
        if "?" not in agent_text:
            break
        parsed, r_payload = call_responder(name, agent_text, spec_text, token, responder_tmp)
        if rp.STOP_EVENT.is_set():
            return interrupted("rate_limited_or_stopped")
        state["responder_rounds"].append({"round": round_idx, "timestamp": now_iso(), "decision": parsed, "payload": r_payload})
        if not parsed.get("needs_answer") or not parsed.get("answer"):
            break
        questions_count += max(1, int(parsed.get("question_count", 1) or 1))
        resume_rounds += 1
        current_prompt = parsed["answer"]
        log(f"[W{worker_id} RESUME] #{item['order']:02d} {run_id} round={resume_rounds} q_total={questions_count}")

    state.update({"session_id": session_id, "is_error": is_error, "hit_max_turns": hit_max_turns,
                  "hit_timeout": hit_timeout, "questions_count": questions_count, "resume_rounds": resume_rounds})
    acc = run_acceptance(repo_dir, ACC4 / f"{name}_first.json", LOGS4 / f"acc_{name}_first", ports)
    t_fp_end = time.monotonic()
    state["first_pass_finished_at"] = now_iso()
    state["first_pass_wall_s"] = round(t_fp_end - t_start, 3)
    state["first_pass_acceptance"] = {"startup_ok": acc.get("startup_ok"), "harness_error": acc.get("harness_error", False),
                                      "passed": acc.get("passed", 0), "failing": failing_ids(acc)}
    state["current_passed"] = acc.get("passed", 0)
    state["current_failing"] = failing_ids(acc)
    fp_mu = {}
    for ar in reversed(state["agent_rounds"]):
        p = ar.get("payload") or {}
        if p.get("modelUsage"):
            fp_mu = mu_totals(p["modelUsage"])
            break
    state["first_pass_mu"] = fp_mu
    state["status"] = "scored"
    save_state(state)
    log(f"[W{worker_id} FIRST] #{item['order']:02d} {run_id} passed={state['current_passed']}/15 q={questions_count} err={is_error} wall={state['first_pass_wall_s']:.0f}s")

    infra = is_error or not session_id or acc.get("harness_error", False)
    if infra:
        state["infra_error"] = {"is_error": is_error, "hit_timeout": hit_timeout, "session_id": session_id, "harness_error": acc.get("harness_error", False)}
        state["status"] = "infra_error"
        save_state(state)
        return "infra_error"

    # Corrections: immediately, same session.
    while state["current_passed"] < 15 and len(state["corrections"]) < MAX_CORRECTION_ROUNDS:
        if rp.STOP_EVENT.is_set():
            return interrupted("stopped")
        k = len(state["corrections"]) + 1
        feedback = build_feedback(state["current_failing"], mapping)
        gap = time.monotonic() - t_fp_end if k == 1 else None
        log(f"[W{worker_id} CORR {k}] {run_id} passed={state['current_passed']} failing={state['current_failing']}" + (f" gap_after_first_score={gap:.1f}s" if gap is not None else ""))
        t0 = time.monotonic()
        started = now_iso()
        payload, rt_timeout, aborted, rc, stdout, stderr = rp.call_claude(
            key=f"exp5:{run_id}:c{k}", prompt=feedback, cwd=repo_dir, config_dir=config_dir,
            token=token, ports=ports, resume_id=session_id, max_turns=MAX_TURNS, timeout_s=WALL_TIMEOUT_S,
        )
        wall = time.monotonic() - t0
        if not rt_timeout and rp.is_rate_limited(payload, stderr, stdout):
            res_txt = rp.redact(str(payload.get("result", ""))[:300]) if payload else ""
            state["corrections"].append({"round": k, "aborted": True, "reason": "rate_limit", "started_at": started, "wall_s": round(wall, 3), "payload": payload})
            save_state(state)
            rp.trigger_global_stop(f"exp5:{run_id}", f"correction round={k} rc={rc} status={payload.get('api_error_status') if payload else None} result={res_txt!r}")
            return interrupted("rate_limited")
        if aborted or rp.STOP_EVENT.is_set():
            state["corrections"].append({"round": k, "aborted": True, "reason": "global_stop", "started_at": started, "wall_s": round(wall, 3)})
            save_state(state)
            return interrupted("stopped")
        rec: dict[str, Any] = {
            "round": k, "aborted": False, "started_at": started, "finished_at": now_iso(), "wall_s": round(wall, 3),
            "gap_since_prev_score_s": round(gap, 3) if gap is not None else None,
            "feedback": feedback, "failing_before": state["current_failing"], "passed_before": state["current_passed"],
            "returncode": rc, "hit_timeout": rt_timeout,
            "session_id_returned": (payload or {}).get("session_id"),
            "payload": payload,
            "stderr_tail": rp.redact(stderr[-600:]) if stderr else "",
            "stdout_tail": rp.redact(stdout[-600:]) if payload is None else "",
            "acceptance": None,
        }
        if payload and payload.get("session_id") and payload.get("session_id") != session_id:
            rec["session_changed"] = True
        state["corrections"].append(rec)
        state["status"] = "correcting"
        save_state(state)
        acc = run_acceptance(repo_dir, ACC4 / f"{name}_round{k}.json", LOGS4 / f"acc_{name}_round{k}", ports)
        rec["acceptance"] = {"startup_ok": acc.get("startup_ok"), "harness_error": acc.get("harness_error", False),
                             "passed": acc.get("passed"), "failing": failing_ids(acc)}
        state["current_passed"] = acc.get("passed", 0)
        state["current_failing"] = failing_ids(acc)
        save_state(state)
        log(f"[W{worker_id} RESULT] {run_id} corr={k} passed={state['current_passed']} wall={wall:.0f}s")

    state["status"] = "done"
    state["finished_at"] = now_iso()
    state["reached_100"] = state["current_passed"] >= 15
    state["censored"] = not state["reached_100"]
    state["correction_rounds"] = len(state["corrections"])
    save_state(state)
    log(f"[W{worker_id} DONE] #{item['order']:02d} {run_id} first={state['first_pass_acceptance']['passed']} rounds={state['correction_rounds']} final={state['current_passed']}")
    return "done"


C3_PORTS = [
    {"orders": 8380, "stock": 8381, "mock": 18891, "dead": 19002},
    {"orders": 8480, "stock": 8481, "mock": 18892, "dead": 19003},
    {"orders": 8580, "stock": 8581, "mock": 18893, "dead": 19004},
]


def worker_loop(slot: int, q: "queue.Queue[dict[str, Any]]", token: str, mapping: dict[str, Any], stats: dict[str, int], lock: threading.Lock, retry_q: list) -> None:
    ports = C3_PORTS[slot]
    while not rp.STOP_EVENT.is_set():
        try:
            item = q.get_nowait()
        except queue.Empty:
            return
        try:
            st = execute(item, slot, ports, token, mapping)
        except Exception as e:
            log(f"[W{slot} ERROR] {item['run_id']}: {e!r}")
            st = "exception"
        finally:
            q.task_done()
        if st in ("infra_error", "exception"):
            with lock:
                retry_q.append((item, st))
        with lock:
            stats[st] = stats.get(st, 0) + 1


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--only", nargs="*", default=[])
    args = ap.parse_args()
    for d in (RAW4, ACC4, LOGS4, RUNS4, CFG4):
        d.mkdir(parents=True, exist_ok=True)
    mapping = json.loads((EXP4 / "feedback_mapping.json").read_text(encoding="utf-8"))
    sched = json.loads((EXP4 / "schedule_c3.json").read_text(encoding="utf-8"))
    token = rp.load_token()
    q: "queue.Queue[dict[str, Any]]" = queue.Queue()
    for item in sched["runs"]:
        if args.only and item["run_id"] not in args.only:
            continue
        q.put(item)
    workers = max(1, min(3, args.workers))
    log(f"start workers={workers} queued={q.qsize()}")
    stats: dict[str, int] = {}
    lock = threading.Lock()
    retry_q: list = []
    ths = [threading.Thread(target=worker_loop, args=(w, q, token, mapping, stats, lock, retry_q)) for w in range(workers)]
    for t in ths:
        t.start()
    for t in ths:
        t.join()
    log(f"main pass finished stats={stats} stop={rp.STOP_EVENT.is_set()} infra_retries_pending={[i['run_id'] for i, _ in retry_q]}")

    # Infra retry: once, from scratch, recorded.
    if retry_q and not rp.STOP_EVENT.is_set():
        rq: "queue.Queue[dict[str, Any]]" = queue.Queue()
        for item, st in retry_q:
            sp = RAW4 / f"{item['run_id']}.json"
            prior = []
            if sp.exists():
                s = json.loads(sp.read_text(encoding="utf-8"))
                prior = s.get("prior_attempts", [])
                archive_attempt(item["run_id"], s.get("attempt_name", item["run_id"]), f"infra_{st}")
            marker = {"run_id": item["run_id"], "attempt_name": None, "status": "pending_retry",
                      "prior_attempts": prior + [{"name": s.get("attempt_name") if sp.exists() else None, "reason": f"infra_{st}", "retried": True}]}
            # keep record of the retry decision
            (ATTEMPTS4).mkdir(parents=True, exist_ok=True)
            (ATTEMPTS4 / f"{item['run_id']}__retry_record.json").write_text(json.dumps(marker, indent=2) + "\n", encoding="utf-8")
            rq.put(item)
        stats2: dict[str, int] = {}
        dummy: list = []
        ths = [threading.Thread(target=worker_loop, args=(w, rq, token, mapping, stats2, lock, dummy)) for w in range(workers)]
        for t in ths:
            t.start()
        for t in ths:
            t.join()
        log(f"retry pass finished stats={stats2} still_failing={[i['run_id'] for i, _ in dummy]}")
    log(f"finished stop={rp.STOP_EVENT.is_set()}")
    return 75 if rp.STOP_EVENT.is_set() else 0


if __name__ == "__main__":
    raise SystemExit(main())
