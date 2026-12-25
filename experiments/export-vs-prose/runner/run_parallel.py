#!/usr/bin/env python3
"""Concurrent (pool) runner for remaining BoxSpec pilot runs."""
from __future__ import annotations

import argparse
import json
import os
import queue
import re
import shutil
import signal
import subprocess
import sys
import threading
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
RUN_CONFIGS_DIR = ROOT / "claude-configs-runs"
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
MAX_TURNS = 60
WALL_TIMEOUT_S = 1800
MAX_RESUME_ROUNDS = 5

RATE_LIMIT_RE = re.compile(
    r"(rate.?limit|usage.?limit|limit reached|resets at|429|overloaded|too many requests|quota|exceeded.*limit|hit your limit)",
    re.IGNORECASE,
)

WORKER_PORTS = [
    {"orders": 8080, "stock": 8081, "mock": 18888, "dead": 18999},
    {"orders": 8180, "stock": 8181, "mock": 18889, "dead": 19000},
    {"orders": 8280, "stock": 8281, "mock": 18890, "dead": 19001},
]

STOP_EVENT = threading.Event()
ACTIVE_LOCK = threading.Lock()
ACTIVE_PROCS: dict[str, subprocess.Popen[str]] = {}
LOG_LOCK = threading.Lock()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def log(msg: str) -> None:
    with LOG_LOCK:
        print(f"{datetime.now().strftime('%H:%M:%S')} {msg}", flush=True)


def redact(s: str) -> str:
    return re.sub(r"sk-ant-[A-Za-z0-9_-]+", "[REDACTED]", s)


def load_token() -> str:
    token = (os.environ.get("CLAUDE_CODE_OAUTH_TOKEN") or os.environ.get("ANTHROPIC_API_KEY") or "").strip()
    if not token:
        raise SystemExit(
            "Set CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY in the environment. Never commit the value."
        )
    return token


def build_prompt(inp: str) -> str:
    return (INPUTS_DIR / "wrapper.md").read_text(encoding="utf-8") + (INPUTS_DIR / f"{inp}.md").read_text(encoding="utf-8")


def is_rate_limited(payload: dict[str, Any] | None, stderr: str, stdout: str) -> bool:
    if payload is not None:
        if payload.get("api_error_status") in (429, 529):
            return True
        if payload.get("is_error"):
            msg = str(payload.get("result", "")) + " " + str(payload.get("subtype", "")) + " " + str(payload.get("api_error", ""))
            if RATE_LIMIT_RE.search(msg):
                return True
            return False
        # Successful JSON payload (is_error=False, status not 429/529): never false-match digits like "429" in usage/cost/result
        return False
    blob = (stderr or "") + "\n" + (stdout[:1000] if stdout else "")
    return bool(RATE_LIMIT_RE.search(blob))


def kill_proc_group(proc: subprocess.Popen[str]) -> None:
    try:
        os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
    except Exception:
        pass
    try:
        proc.wait(timeout=3)
    except Exception:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
        except Exception:
            pass


def trigger_global_stop(run_id: str, detail: str) -> None:
    with ACTIVE_LOCK:
        if not STOP_EVENT.is_set():
            with open(RESULTS_DIR / "rate_limits.log", "a", encoding="utf-8") as f:
                f.write(f"{now_iso()} run={run_id} {detail}\n")
        STOP_EVENT.set()
        procs = list(ACTIVE_PROCS.items())
    log(f"[ABORT_RATE_LIMIT] triggered by {run_id}: {detail} — stopping {len(procs)} active proc(s)")
    for rid, p in procs:
        log(f"[STOP_PROC] killing {rid} pid={p.pid}")
        kill_proc_group(p)


def make_isolated_config(flow: str, run_id: str) -> Path:
    src = CONFIGS_DIR / flow
    dst = RUN_CONFIGS_DIR / run_id
    if dst.exists():
        shutil.rmtree(dst)
    dst.mkdir(parents=True, exist_ok=True)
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


def call_claude(
    key: str,
    prompt: str,
    cwd: Path,
    config_dir: Path,
    token: str,
    ports: dict[str, int] | None = None,
    resume_id: str | None = None,
    max_turns: int = MAX_TURNS,
    timeout_s: int = WALL_TIMEOUT_S,
) -> tuple[dict[str, Any] | None, bool, bool, int, str, str]:
    if STOP_EVENT.is_set():
        return None, False, True, -2, "", "stopped"

    cmd = [
        "claude", "-p", prompt, "--model", MODEL,
        "--output-format", "json", "--permission-mode", "bypassPermissions",
        "--max-turns", str(max_turns),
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
    if ports is not None:
        env["ORDERS_PORT"] = str(ports["orders"])
        env["STOCK_PORT"] = str(ports["stock"])
        env["STOCK_API_URL"] = f"http://127.0.0.1:{ports['stock']}"

    proc = subprocess.Popen(
        cmd, cwd=str(cwd), env=env,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
        start_new_session=True,
    )
    with ACTIVE_LOCK:
        ACTIVE_PROCS[key] = proc

    try:
        stdout, stderr = proc.communicate(timeout=timeout_s)
        rc = proc.returncode
        hit_timeout = False
    except subprocess.TimeoutExpired:
        kill_proc_group(proc)
        stdout, stderr = proc.communicate()
        rc = -1
        hit_timeout = True
    finally:
        with ACTIVE_LOCK:
            ACTIVE_PROCS.pop(key, None)

    stdout, stderr = stdout or "", stderr or ""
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

    return payload, hit_timeout, STOP_EVENT.is_set(), rc, stdout, stderr


def call_responder(run_id: str, agent_text: str, spec_text: str, token: str, tmp_dir: Path) -> tuple[dict[str, Any], dict[str, Any] | None]:
    cfg = RUN_CONFIGS_DIR / f"{run_id}_responder"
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
    payload, _, _, rc, stdout, stderr = call_claude(
        key=f"{run_id}:responder", prompt=prompt, cwd=tmp_dir, config_dir=cfg,
        token=token, ports=None, resume_id=None, max_turns=1, timeout_s=120,
    )
    if is_rate_limited(payload, stderr, stdout):
        res_txt = redact(str(payload.get("result", ""))[:300]) if payload else ""
        trigger_global_stop(run_id, f"responder rc={rc} status={payload.get('api_error_status') if payload else None} result={res_txt!r} err={redact(stderr[:200])!r}")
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


def run_acceptance(repo_dir: Path, run_id: str, ports: dict[str, int]) -> dict[str, Any]:
    out_path = ACC_DIR / f"{run_id}.json"
    log_dir = LOGS_DIR / f"acc_{run_id}"
    for p in (ports["orders"], ports["stock"]):
        subprocess.run(["fuser", "-k", f"{p}/tcp"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        proc = subprocess.run(
            [
                acceptance_python(), str(ACCEPTANCE_PY), str(repo_dir),
                "--out", str(out_path), "--log-dir", str(log_dir),
                "--orders-port", str(ports["orders"]),
                "--stock-port", str(ports["stock"]),
                "--mock-port", str(ports["mock"]),
                "--dead-port", str(ports["dead"]),
            ],
            capture_output=True, text=True, timeout=180,
        )
        if out_path.exists():
            return json.loads(out_path.read_text(encoding="utf-8"))
        return {"startup_ok": False, "startup_detail": f"acc rc={proc.returncode} err={proc.stderr[-300:]}", "passed": 0, "total": 15, "score": 0.0, "tests": []}
    except Exception as e:
        return {"startup_ok": False, "startup_detail": repr(e), "passed": 0, "total": 15, "score": 0.0, "tests": []}


def execute_run(item: dict[str, Any], worker_id: int, ports: dict[str, int], token: str) -> str:
    run_id, flow, inp = item["run_id"], item["flow"], item["input"]
    raw_path = RAW_DIR / f"{run_id}.json"
    acc_path = ACC_DIR / f"{run_id}.json"
    if raw_path.exists() and acc_path.exists():
        log(f"[W{worker_id} SKIP] #{item['order']:02d} {run_id}")
        return "skipped"
    if STOP_EVENT.is_set():
        return "stopped"

    log(f"[W{worker_id} START] #{item['order']:02d} {run_id} ports={ports['orders']}/{ports['stock']}")
    repo_dir = RUNS_DIR / run_id
    config_dir = make_isolated_config(flow, run_id)
    responder_tmp = LOGS_DIR / f"resp_cwd_{run_id}"
    responder_tmp.mkdir(parents=True, exist_ok=True)
    spec_text = (INPUTS_DIR / f"{inp}.md").read_text(encoding="utf-8")
    current_prompt = build_prompt(inp)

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

    for round_idx in range(MAX_RESUME_ROUNDS + 1):
        if STOP_EVENT.is_set():
            return "stopped"
        payload, rt_timeout, aborted, rc, stdout, stderr = call_claude(
            key=f"{run_id}:r{round_idx}",
            prompt=current_prompt,
            cwd=repo_dir,
            config_dir=config_dir,
            token=token,
            ports=ports,
            resume_id=session_id if round_idx > 0 else None,
        )
        if not rt_timeout and is_rate_limited(payload, stderr, stdout):
            res_txt = redact(str(payload.get("result", ""))[:300]) if payload else ""
            trigger_global_stop(
                run_id,
                f"attempt=1 round={round_idx} rc={rc} status={payload.get('api_error_status') if payload else None} "
                f"subtype={payload.get('subtype') if payload else None} result={res_txt!r} err={redact(stderr[:200])!r}",
            )
            return "rate_limited"
        if aborted or STOP_EVENT.is_set():
            return "stopped"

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

        parsed, r_payload = call_responder(run_id, agent_text, spec_text, token, responder_tmp)
        if STOP_EVENT.is_set():
            return "stopped"
        responder_rounds.append({"round": round_idx, "timestamp": now_iso(), "decision": parsed, "payload": r_payload})
        if not parsed.get("needs_answer") or not parsed.get("answer"):
            break

        questions_count += max(1, int(parsed.get("question_count", 1) or 1))
        resume_rounds += 1
        current_prompt = parsed["answer"]
        log(f"[W{worker_id} RESUME] #{item['order']:02d} {run_id} round={resume_rounds} q_total={questions_count}")

    if STOP_EVENT.is_set():
        return "stopped"

    acc = run_acceptance(repo_dir, run_id, ports)
    last_mu = {}
    for ar in reversed(agent_rounds):
        p = ar.get("payload") or {}
        if p.get("modelUsage"):
            last_mu = p["modelUsage"]
            break
    tok_excl = sum(int(m.get("inputTokens", 0) or 0) + int(m.get("outputTokens", 0) or 0) + int(m.get("cacheCreationInputTokens", 0) or 0) for m in last_mu.values())
    tok_incl = tok_excl + sum(int(m.get("cacheReadInputTokens", 0) or 0) for m in last_mu.values())
    turns = sum(int((ar.get("payload") or {}).get("num_turns", 0) or 0) for ar in agent_rounds)

    record = {
        "run_id": run_id,
        "order": item["order"],
        "flow": flow,
        "input": inp,
        "rep": item["rep"],
        "model": MODEL,
        "concurrent": True,
        "worker_id": worker_id,
        "ports": ports,
        "started_at": started_at,
        "finished_at": now_iso(),
        "session_id": session_id,
        "is_error": is_error,
        "hit_max_turns": hit_max_turns,
        "hit_timeout": hit_timeout,
        "rate_limited_events": 0,
        "questions_count": questions_count,
        "resume_rounds": resume_rounds,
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
    tmp_raw = RAW_DIR / f".{run_id}.json.tmp"
    tmp_raw.write_text(json.dumps(record, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    tmp_raw.replace(raw_path)

    log(
        f"[W{worker_id} DONE] #{item['order']:02d} {run_id} tok_excl={tok_excl} tok_incl={tok_incl} "
        f"turns={turns} q={questions_count} acc={acc.get('passed',0)}/{acc.get('total',15)} "
        f"err={is_error} maxt={hit_max_turns} to={hit_timeout}"
    )
    return "done"


def worker_loop(worker_id: int, q: queue.Queue[dict[str, Any]], token: str, stats: dict[str, int], lock: threading.Lock) -> None:
    ports = WORKER_PORTS[worker_id]
    while not STOP_EVENT.is_set():
        try:
            item = q.get_nowait()
        except queue.Empty:
            return
        try:
            status = execute_run(item, worker_id, ports, token)
            with lock:
                stats[status] = stats.get(status, 0) + 1
        except Exception as e:
            log(f"[W{worker_id} ERROR] {item['run_id']}: {e!r}")
            with lock:
                stats["exception"] = stats.get("exception", 0) + 1
        finally:
            q.task_done()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--exclude", nargs="*", default=[])
    ap.add_argument("--ports-offset", type=int, default=0, help="Skip first K port slots")
    args = ap.parse_args()

    workers = max(1, min(3, args.workers))
    sched = json.loads((RESULTS_DIR / "schedule.json").read_text(encoding="utf-8"))
    runs = sched["runs"]
    excluded = set(args.exclude)

    q: queue.Queue[dict[str, Any]] = queue.Queue()
    for item in runs:
        if item["run_id"] in excluded:
            continue
        raw_p = RAW_DIR / f"{item['run_id']}.json"
        acc_p = ACC_DIR / f"{item['run_id']}.json"
        if raw_p.exists() and acc_p.exists():
            continue
        q.put(item)

    token = load_token()
    RUN_CONFIGS_DIR.mkdir(parents=True, exist_ok=True)
    log(f"Starting parallel pool: workers={workers} ports_offset={args.ports_offset} pending={q.qsize()}")
    stats: dict[str, int] = {}
    lock = threading.Lock()
    threads = [
        threading.Thread(target=worker_loop, args=(args.ports_offset + wid, q, token, stats, lock), daemon=False)
        for wid in range(workers)
    ]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    log(f"Parallel pool finished: stats={stats} stop_set={STOP_EVENT.is_set()}")
    return 75 if STOP_EVENT.is_set() else 0


if __name__ == "__main__":
    raise SystemExit(main())
