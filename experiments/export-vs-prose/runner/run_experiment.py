#!/usr/bin/env python3
"""Reproducible pilot runner for BoxSpec export vs prose vs short description."""
from __future__ import annotations

import argparse
import json
import os
import random
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(os.environ.get("BOXSPEC_EXP_ROOT", Path(__file__).resolve().parent.parent))
INPUTS_DIR = ROOT / "inputs"
RUNS_DIR = ROOT / "runs"
RESULTS_DIR = ROOT / "results"
RAW_DIR = RESULTS_DIR / "raw"
ACC_DIR = RESULTS_DIR / "acceptance"
LOGS_DIR = ROOT / "logs"
CONFIGS_DIR = ROOT / "claude-configs"
ACCEPTANCE_PY = ROOT / "acceptance" / "run_acceptance.py"


def acceptance_python() -> str:
    override = os.environ.get("BOXSPEC_ACCEPTANCE_PYTHON")
    if override:
        return override
    venv_python = ROOT / "acceptance" / ".venv" / "bin" / "python"
    if venv_python.exists():
        return str(venv_python)
    return sys.executable

MODEL = "claude-opus-5-6"
SEED = 20261224
MAX_TURNS = 60
WALL_TIMEOUT_S = 1800
MAX_RESUME_ROUNDS = 5
FLOWS = ["superpowers", "pstack", "aihero"]
INPUTS = ["A", "B", "C"]
REPS = [1, 2, 3]

RATE_LIMIT_RE = re.compile(
    r"(rate.?limit|usage.?limit|limit reached|resets at|429|overloaded|too many requests|quota|exceeded.*limit|hit your limit)",
    re.IGNORECASE,
)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def load_token() -> str:
    token = (os.environ.get("CLAUDE_CODE_OAUTH_TOKEN") or os.environ.get("ANTHROPIC_API_KEY") or "").strip()
    if not token:
        raise SystemExit(
            "Set CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY in the environment. Never commit the value."
        )
    return token


def make_schedule() -> list[dict[str, Any]]:
    items = [
        {"run_id": f"{flow}_{inp}_r{rep}", "flow": flow, "input": inp, "rep": rep}
        for flow in FLOWS
        for inp in INPUTS
        for rep in REPS
    ]
    rng = random.Random(SEED)
    rng.shuffle(items)
    for idx, item in enumerate(items, start=1):
        item["order"] = idx
    return items


def build_prompt(inp: str) -> str:
    return (INPUTS_DIR / "wrapper.md").read_text(encoding="utf-8") + (INPUTS_DIR / f"{inp}.md").read_text(encoding="utf-8")


def is_rate_limited(payload: dict[str, Any] | None, stderr: str, stdout: str) -> bool:
    if payload is not None:
        if payload.get("api_error_status") in (429, 529):
            return True
        if payload.get("is_error"):
            msg = str(payload.get("result", "")) + " " + str(payload.get("subtype", ""))
            if RATE_LIMIT_RE.search(msg):
                return True
    blob = (stderr or "") + "\n" + (stdout[:1000] if stdout else "")
    return bool(RATE_LIMIT_RE.search(blob))


def call_claude(
    prompt: str,
    cwd: Path,
    config_dir: Path,
    token: str,
    resume_id: str | None = None,
    max_turns: int = MAX_TURNS,
    timeout_s: int = WALL_TIMEOUT_S,
) -> tuple[dict[str, Any] | None, bool, int, str, str]:
    cmd = [
        "claude",
        "-p",
        prompt,
        "--model",
        MODEL,
        "--output-format",
        "json",
        "--permission-mode",
        "bypassPermissions",
        "--max-turns",
        str(max_turns),
    ]
    if resume_id:
        cmd.extend(["--resume", resume_id])

    env = os.environ.copy()
    env["CLAUDE_CONFIG_DIR"] = str(config_dir)
    if os.environ.get("CLAUDE_CODE_OAUTH_TOKEN"):
        env["CLAUDE_CODE_OAUTH_TOKEN"] = token
        env.pop("ANTHROPIC_API_KEY", None)
    else:
        env["ANTHROPIC_API_KEY"] = token
        env.pop("CLAUDE_CODE_OAUTH_TOKEN", None)

    try:
        proc = subprocess.run(cmd, cwd=str(cwd), env=env, capture_output=True, text=True, timeout=timeout_s)
        stdout, stderr = proc.stdout or "", proc.stderr or ""
        payload = None
        for line in reversed(stdout.splitlines()):
            s = line.strip()
            if s.startswith("{") and s.endswith("}"):
                try:
                    payload = json.loads(s)
                    break
                except json.JSONDecodeError:
                    pass
        if payload is None and stdout.strip().startswith("{"):
            try:
                payload = json.loads(stdout.strip())
            except json.JSONDecodeError:
                payload = None
        return payload, False, proc.returncode, stdout, stderr
    except subprocess.TimeoutExpired as e:
        out = e.stdout.decode("utf-8", errors="replace") if isinstance(e.stdout, bytes) else (e.stdout or "")
        err = e.stderr.decode("utf-8", errors="replace") if isinstance(e.stderr, bytes) else (e.stderr or "")
        return None, True, -1, out, err


def call_responder(agent_text: str, spec_text: str, token: str, tmp_dir: Path) -> tuple[dict[str, Any], dict[str, Any] | None]:
    responder_cfg = CONFIGS_DIR / "responder-empty"
    responder_cfg.mkdir(parents=True, exist_ok=True)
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
    payload, _, _, _, _ = call_claude(
        prompt=prompt,
        cwd=tmp_dir,
        config_dir=responder_cfg,
        token=token,
        resume_id=None,
        max_turns=1,
        timeout_s=120,
    )
    parsed: dict[str, Any] = {"needs_answer": False, "question_count": 0, "answer": ""}
    if payload and not payload.get("is_error"):
        raw_res = str(payload.get("result", "")).strip()
        raw_res = re.sub(r"^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$", "", raw_res, flags=re.IGNORECASE).strip()
        try:
            obj = json.loads(raw_res)
            parsed["needs_answer"] = bool(obj.get("needs_answer", False))
            parsed["question_count"] = int(obj.get("question_count", 0) or 0)
            parsed["answer"] = str(obj.get("answer", "")).strip()
        except Exception:
            m = re.search(r"\{[\s\S]*\}", raw_res)
            if m:
                try:
                    obj = json.loads(m.group(0))
                    parsed["needs_answer"] = bool(obj.get("needs_answer", False))
                    parsed["question_count"] = int(obj.get("question_count", 0) or 0)
                    parsed["answer"] = str(obj.get("answer", "")).strip()
                except Exception:
                    pass
    return parsed, payload


def init_empty_repo(repo_dir: Path) -> None:
    if repo_dir.exists():
        shutil.rmtree(repo_dir)
    repo_dir.mkdir(parents=True, exist_ok=True)
    subprocess.run(["git", "init", "-q"], cwd=str(repo_dir), check=True)
    subprocess.run(["git", "config", "user.name", "BoxSpec Experiment"], cwd=str(repo_dir), check=True)
    subprocess.run(["git", "config", "user.email", "exp@local"], cwd=str(repo_dir), check=True)


def run_acceptance(repo_dir: Path, run_id: str) -> dict[str, Any]:
    out_path = ACC_DIR / f"{run_id}.json"
    log_dir = LOGS_DIR / f"acc_{run_id}"
    try:
        proc = subprocess.run(
            [acceptance_python(), str(ACCEPTANCE_PY), str(repo_dir), "--out", str(out_path), "--log-dir", str(log_dir)],
            capture_output=True,
            text=True,
            timeout=180,
        )
        if out_path.exists():
            return json.loads(out_path.read_text(encoding="utf-8"))
        return {"startup_ok": False, "startup_detail": f"acc rc={proc.returncode} err={proc.stderr[-300:]}", "passed": 0, "total": 15, "score": 0.0, "tests": []}
    except Exception as e:
        return {"startup_ok": False, "startup_detail": repr(e), "passed": 0, "total": 15, "score": 0.0, "tests": []}


def extract_usage(payload: dict[str, Any] | None) -> dict[str, Any]:
    if not payload:
        return {
            "input_tokens": 0, "output_tokens": 0, "cache_creation_input_tokens": 0,
            "cache_read_input_tokens": 0, "thinking_tokens": 0, "num_turns": 0,
            "duration_ms": 0, "total_cost_usd": 0.0, "models_used": [],
        }
    u = payload.get("usage") or {}
    out_det = u.get("output_tokens_details") or {}
    mu = payload.get("modelUsage") or {}
    return {
        "input_tokens": int(u.get("input_tokens", 0) or 0),
        "output_tokens": int(u.get("output_tokens", 0) or 0),
        "cache_creation_input_tokens": int(u.get("cache_creation_input_tokens", 0) or 0),
        "cache_read_input_tokens": int(u.get("cache_read_input_tokens", 0) or 0),
        "thinking_tokens": int(out_det.get("thinking_tokens", 0) or 0),
        "num_turns": int(payload.get("num_turns", 0) or 0),
        "duration_ms": int(payload.get("duration_ms", 0) or 0),
        "total_cost_usd": float(payload.get("total_cost_usd", 0.0) or 0.0),
        "models_used": sorted(mu.keys()) if isinstance(mu, dict) else [],
    }


def log_rate_limit(run_id: str, detail: str) -> None:
    with open(RESULTS_DIR / "rate_limits.log", "a", encoding="utf-8") as f:
        f.write(f"{now_iso()} run={run_id} {detail}\n")


def redact(s: str) -> str:
    return re.sub(r"sk-ant-[A-Za-z0-9_-]+", "[REDACTED]", s)


def execute_run(item: dict[str, Any], token: str, max_rate_wait_s: int = 3600) -> str:
    run_id, flow, inp = item["run_id"], item["flow"], item["input"]
    raw_path = RAW_DIR / f"{run_id}.json"
    acc_path = ACC_DIR / f"{run_id}.json"
    if raw_path.exists() and acc_path.exists():
        print(f"[SKIP] {run_id} already completed", flush=True)
        return "skipped"

    repo_dir = RUNS_DIR / run_id
    config_dir = CONFIGS_DIR / flow
    spec_text = (INPUTS_DIR / f"{inp}.md").read_text(encoding="utf-8")
    current_prompt = build_prompt(inp)
    responder_tmp = LOGS_DIR / "responder_cwd"
    responder_tmp.mkdir(parents=True, exist_ok=True)

    init_empty_repo(repo_dir)
    started_at = now_iso()
    agent_rounds: list[dict[str, Any]] = []
    responder_rounds: list[dict[str, Any]] = []
    questions_count = 0
    resume_rounds = 0
    hit_timeout = False
    hit_max_turns = False
    is_error = False
    session_id: str | None = None
    rate_limited_events = 0

    for round_idx in range(MAX_RESUME_ROUNDS + 1):
        attempt = 0
        waited_s = 0
        while True:
            payload, rt_timeout, rc, stdout, stderr = call_claude(
                prompt=current_prompt,
                cwd=repo_dir,
                config_dir=config_dir,
                token=token,
                resume_id=session_id if round_idx > 0 else None,
            )
            if not rt_timeout and is_rate_limited(payload, stderr, stdout):
                rate_limited_events += 1
                attempt += 1
                wait_s = min(600, 60 * (2 ** min(attempt - 1, 4)))
                msg = f"attempt={attempt} round={round_idx} rc={rc} status={payload.get('api_error_status') if payload else None} subtype={payload.get('subtype') if payload else None} result={redact(str(payload.get('result',''))[:300]) if payload else ''} err={redact(stderr[:200])!r}"
                log_rate_limit(run_id, msg)
                print(f"[RATE_LIMIT] {run_id} {msg}", flush=True)
                print(f"[ABORT_RATE_LIMIT] {run_id} {msg}", flush=True)
                raise SystemExit(75)
            break

        agent_rounds.append({
            "round": round_idx,
            "timestamp": now_iso(),
            "hit_timeout": rt_timeout,
            "returncode": rc,
            "payload": payload,
            "stderr_tail": redact(stderr[-600:]) if stderr else "",
            "stdout_tail": redact(stdout[-600:]) if payload is None else "",
        })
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
        if hit_max_turns or round_idx >= MAX_RESUME_ROUNDS:
            break

        agent_text = str(payload.get("result", "") or "")
        if "?" not in agent_text:
            break

        parsed, r_payload = call_responder(agent_text, spec_text, token, responder_tmp)
        responder_rounds.append({"round": round_idx, "timestamp": now_iso(), "decision": parsed, "payload": r_payload})
        if not parsed.get("needs_answer") or not parsed.get("answer"):
            break

        questions_count += max(1, int(parsed.get("question_count", 1) or 1))
        resume_rounds += 1
        current_prompt = parsed["answer"]
        print(f"[RESUME] {run_id} round={resume_rounds} q_total={questions_count}", flush=True)

    subprocess.run(["fuser", "-k", "8080/tcp"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    subprocess.run(["fuser", "-k", "8081/tcp"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    acc = run_acceptance(repo_dir, run_id)

    sum_u = {
        "input_tokens": 0, "output_tokens": 0, "cache_creation_input_tokens": 0,
        "cache_read_input_tokens": 0, "thinking_tokens": 0, "num_turns": 0,
        "duration_ms": 0, "total_cost_usd": 0.0,
    }
    models_set: set[str] = set()
    for ar in agent_rounds:
        eu = extract_usage(ar.get("payload"))
        for k in sum_u:
            sum_u[k] += eu[k]
        models_set.update(eu["models_used"])

    resp_u = {
        "input_tokens": 0, "output_tokens": 0, "cache_creation_input_tokens": 0,
        "cache_read_input_tokens": 0, "duration_ms": 0, "total_cost_usd": 0.0,
    }
    for rr in responder_rounds:
        eu = extract_usage(rr.get("payload"))
        for k in resp_u:
            resp_u[k] += eu[k]

    record = {
        "run_id": run_id,
        "order": item["order"],
        "flow": flow,
        "input": inp,
        "rep": item["rep"],
        "model": MODEL,
        "started_at": started_at,
        "finished_at": now_iso(),
        "session_id": session_id,
        "is_error": is_error,
        "hit_max_turns": hit_max_turns,
        "hit_timeout": hit_timeout,
        "rate_limited_events": rate_limited_events,
        "questions_count": questions_count,
        "resume_rounds": resume_rounds,
        "models_used": sorted(models_set),
        "usage_sum": {
            **sum_u,
            "total_excl_cache_read": sum_u["input_tokens"] + sum_u["output_tokens"] + sum_u["cache_creation_input_tokens"],
            "total_incl_cache_read": sum_u["input_tokens"] + sum_u["output_tokens"] + sum_u["cache_creation_input_tokens"] + sum_u["cache_read_input_tokens"],
        },
        "responder_usage_sum": {
            **resp_u,
            "total_excl_cache_read": resp_u["input_tokens"] + resp_u["output_tokens"] + resp_u["cache_creation_input_tokens"],
            "total_incl_cache_read": resp_u["input_tokens"] + resp_u["output_tokens"] + resp_u["cache_creation_input_tokens"] + resp_u["cache_read_input_tokens"],
        },
        "acceptance_summary": {
            "startup_ok": acc.get("startup_ok", False),
            "passed": acc.get("passed", 0),
            "total": acc.get("total", 15),
            "score": acc.get("score", 0.0),
        },
        "agent_rounds": agent_rounds,
        "responder_rounds": responder_rounds,
    }

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    raw_path.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(
        f"[DONE] #{item['order']:02d} {run_id} tok_excl={record['usage_sum']['total_excl_cache_read']} "
        f"tok_incl={record['usage_sum']['total_incl_cache_read']} turns={sum_u['num_turns']} q={questions_count} "
        f"dur_m={sum_u['duration_ms']/60000:.2f} acc={acc.get('passed',0)}/{acc.get('total',15)} "
        f"err={is_error} maxt={hit_max_turns} to={hit_timeout}",
        flush=True,
    )
    return "done"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", nargs="*", default=None)
    ap.add_argument("--max-runs", type=int, default=None)
    ap.add_argument("--schedule-only", action="store_true")
    args = ap.parse_args()

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    ACC_DIR.mkdir(parents=True, exist_ok=True)
    LOGS_DIR.mkdir(parents=True, exist_ok=True)

    schedule = make_schedule()
    sched_path = RESULTS_DIR / "schedule.json"
    sched_path.write_text(json.dumps({"seed": SEED, "model": MODEL, "runs": schedule}, indent=2) + "\n", encoding="utf-8")
    if args.schedule_only:
        print(f"Wrote schedule ({len(schedule)} runs) to {sched_path}")
        return 0

    token = load_token()
    executed = 0
    for item in schedule:
        if args.only and item["run_id"] not in args.only:
            continue
        if execute_run(item, token) == "done":
            executed += 1
            if args.max_runs is not None and executed >= args.max_runs:
                print(f"[STOP] Reached --max-runs={args.max_runs}", flush=True)
                break
    print(f"Batch finished. Newly executed: {executed}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
