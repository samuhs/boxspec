#!/usr/bin/env python3
"""Runner for boxspec #87: experiment diagram export (C) vs prose (A).

Pattern reused from experiments/export-vs-prose/exp5_c3_real_exporter/run_c3.py:
claude -p --output-format json --permission-mode bypassPermissions, isolated CLAUDE_CONFIG_DIR per run,
automatic responder for clarifying questions (answers only from the same arm's specification),
clean stop on usage/rate limit, one retry for infrastructure failures.

Differences: no acceptance suite and no correction loop; the first delivery (the two files written by the
agent) is scored afterwards by harness/score.py. Workspaces live outside the package (default
/workspace/boxspec-87-runs) so run directories never pollute the published logs.

The OAuth token is read from ~/.secrets/claude_oauth_token into memory only; it is never printed or written.
Exit code 75 = stopped on usage/rate limit.
"""
from __future__ import annotations
import argparse, json, os, queue, random, re, shutil, signal, subprocess, threading, time
from datetime import datetime, timezone
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
RAW = HERE / "raw"
RUNS = Path(os.environ.get("BOXSPEC87_RUNS", "/workspace/boxspec-87-runs"))
MODEL = "claude-opus-5-6"
MAX_TURNS = 40
WALL_TIMEOUT_S = 1200
MAX_RESPONDER_ROUNDS = 5
RATE_LIMIT_RE = re.compile(r"rate.?limit|usage limit|limit reached|overloaded|quota|429|529", re.I)
STOP = threading.Event()
LOCK = threading.Lock()
SCENARIOS = ["s1-churn", "s2-demand", "s3-ticket"]


def now_iso():
    return datetime.now(timezone.utc).isoformat()


def redact(s: str) -> str:
    s = re.sub(r"sk-ant-[A-Za-z0-9_-]+", "[REDACTED]", s or "")
    return s.replace(str(Path.home()), "~")


def log(msg):
    print(f"{datetime.now().strftime('%H:%M:%S')} {redact(msg)}", flush=True)


def load_token():
    return (Path.home() / ".secrets" / "claude_oauth_token").read_text(encoding="utf-8").strip()


def schedule():
    items = [{"scenario": s, "condition": c, "rep": r} for s in SCENARIOS for c in ("A", "C") for r in (1, 2, 3)]
    random.Random(20261226).shuffle(items)
    for i, it in enumerate(items, 1):
        it["order"] = i
        it["run_id"] = f"{it['scenario']}_{it['condition']}_r{it['rep']}"
    return items


def call_claude(prompt, cwd, config_dir, token, resume_id=None, max_turns=MAX_TURNS, timeout_s=WALL_TIMEOUT_S):
    if STOP.is_set():
        return None, False, -2, "", "stopped"
    cmd = ["claude", "-p", prompt, "--model", MODEL, "--output-format", "json",
           "--permission-mode", "bypassPermissions", "--max-turns", str(max_turns)]
    if resume_id:
        cmd += ["--resume", resume_id]
    env = os.environ.copy()
    env["CLAUDE_CODE_OAUTH_TOKEN"] = token
    env["CLAUDE_CONFIG_DIR"] = str(config_dir)
    env.pop("ANTHROPIC_API_KEY", None)
    proc = subprocess.Popen(cmd, cwd=str(cwd), env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            text=True, start_new_session=True)
    try:
        stdout, stderr = proc.communicate(timeout=timeout_s)
        rc, hit_timeout = proc.returncode, False
    except subprocess.TimeoutExpired:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
        except Exception:
            pass
        stdout, stderr = proc.communicate()
        rc, hit_timeout = -1, True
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
    return payload, hit_timeout, rc, redact(stdout), redact(stderr)


def is_rate_limited(payload, stderr, stdout):
    if payload is not None:
        if payload.get("api_error_status") in (429, 529):
            return True
        if payload.get("is_error"):
            msg = str(payload.get("result", "")) + " " + str(payload.get("subtype", "")) + " " + str(payload.get("api_error", ""))
            return bool(RATE_LIMIT_RE.search(msg))
        return False
    return bool(RATE_LIMIT_RE.search((stderr or "") + "\n" + (stdout or "")[:1000]))


def call_responder(name, agent_text, spec_text, token, tmp_dir):
    cfg = RUNS / "configs" / f"{name}_responder"
    cfg.mkdir(parents=True, exist_ok=True)
    prompt = (
        "You are an automated specification responder for a controlled benchmark.\n"
        "Read the agent's final message below and decide whether the agent stopped BEFORE completing the task "
        "to ask the user one or more clarifying/blocking questions that require an answer to proceed.\n"
        "Ignore polite closing offers like 'Let me know if you need anything else' or rhetorical questions after a finished task.\n"
        "If needs_answer is true, answer EVERY question strictly using ONLY the SPECIFICATION block below. "
        "Do NOT invent any details not written in the SPECIFICATION. For anything not specified there, write exactly: "
        "'não especificado, decida você'. Keep your answer concise and direct, and instruct the agent to finish writing the two files.\n"
        "Respond with ONLY a single JSON object (no markdown fences): "
        '{"needs_answer": true/false, "question_count": <int>, "answer": "<string>"}\n\n'
        "=== SPECIFICATION ===\n" + spec_text + "\n\n=== AGENT FINAL MESSAGE ===\n" + agent_text[-4000:] + "\n"
    )
    payload, _, rc, stdout, stderr = call_claude(prompt, tmp_dir, cfg, token, max_turns=1, timeout_s=180)
    if is_rate_limited(payload, stderr, stdout):
        STOP.set()
        log(f"rate/usage limit in responder {name}")
    parsed = {"needs_answer": False, "question_count": 0, "answer": ""}
    if payload and not payload.get("is_error"):
        raw = str(payload.get("result", "")).strip()
        raw = re.sub(r"^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$", "", raw, flags=re.I).strip()
        obj = None
        try:
            obj = json.loads(raw)
        except Exception:
            m = re.search(r"\{[\s\S]*\}", raw)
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


def snapshot(repo: Path) -> dict:
    files = {}
    for p in sorted(repo.rglob("*")):
        if p.is_file() and ".git" not in p.relative_to(repo).parts:
            try:
                files[str(p.relative_to(repo))] = p.read_text(encoding="utf-8", errors="replace")
            except Exception as e:
                files[str(p.relative_to(repo))] = f"<unreadable: {e!r}>"
    return files


def pick(files: dict, kind: str):
    """Pre-registered file discovery. kind = 'doc' or 'pipeline'."""
    want = "docs/experiments-doc/experiment.md" if kind == "doc" else "docs/experiments-pipeline/experiment.md"
    if want in files:
        return want
    mds = [f for f in files if f.endswith(".md")]
    if kind == "doc":
        cands = [f for f in mds if "experiments-doc/" in f or Path(f).name in ("to-doc.md",)]
        cands = cands or [f for f in mds if "pipeline" not in f.lower()]
    else:
        cands = [f for f in mds if "experiments-pipeline/" in f or "pipeline" in Path(f).name.lower()]
    return sorted(cands)[0] if cands else None


def save(state):
    RAW.mkdir(parents=True, exist_ok=True)
    p = RAW / f"{state['run_id']}.json"
    with LOCK:
        tmp = p.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        tmp.replace(p)


def execute(item, worker, token):
    run_id = item["run_id"]
    sp = RAW / f"{run_id}.json"
    prior = []
    if sp.exists():
        st = json.loads(sp.read_text(encoding="utf-8"))
        if st.get("status") == "done":
            log(f"[W{worker} SKIP] {run_id}")
            return "skipped"
        prior = st.get("prior_attempts", []) + [{"attempt": st.get("attempt"), "status": st.get("status")}]
        arch = RUNS / "attempts" / f"{st.get('attempt', run_id)}__{datetime.now().strftime('%H%M%S')}"
        arch.mkdir(parents=True, exist_ok=True)
        shutil.move(str(sp), str(arch / sp.name))
    if STOP.is_set():
        return "stopped"
    n = len(prior) + 1
    attempt = run_id if n == 1 else f"{run_id}__a{n}"
    while (RUNS / "work" / attempt).exists():
        n += 1
        attempt = f"{run_id}__a{n}"
    repo = RUNS / "work" / attempt
    cfg = RUNS / "configs" / attempt
    repo.mkdir(parents=True)
    cfg.mkdir(parents=True)
    subprocess.run(["git", "init", "-q"], cwd=repo, check=True)
    spec = (HERE / "inputs" / f"{item['scenario']}.{item['condition']}.md").read_text(encoding="utf-8")
    prompt = (HERE / "inputs" / "wrapper.md").read_text(encoding="utf-8") + spec
    state = {**item, "attempt": attempt, "model": MODEL, "worker": worker, "prior_attempts": prior,
             "started_at": now_iso(), "status": "running", "agent_rounds": [], "responder_rounds": [],
             "questions_count": 0, "resume_rounds": 0}
    save(state)
    log(f"[W{worker} START] #{item['order']:02d} {run_id} attempt={attempt}")
    t0 = time.monotonic()
    session_id = None
    current = prompt
    is_error = hit_timeout = hit_max_turns = False
    q = 0
    for rnd in range(MAX_RESPONDER_ROUNDS + 1):
        payload, to, rc, stdout, stderr = call_claude(current, repo, cfg, token, resume_id=session_id if rnd else None)
        if not to and is_rate_limited(payload, stderr, stdout):
            STOP.set()
            state["status"] = "rate_limited"
            state["agent_rounds"].append({"round": rnd, "payload": payload, "stderr_tail": stderr[-600:]})
            save(state)
            log(f"[W{worker} RATE LIMIT] {run_id}")
            return "rate_limited"
        state["agent_rounds"].append({"round": rnd, "timestamp": now_iso(), "hit_timeout": to, "returncode": rc,
                                      "payload": payload, "stderr_tail": stderr[-600:],
                                      "stdout_tail": stdout[-600:] if payload is None else ""})
        save(state)
        if to or payload is None:
            is_error = True
            hit_timeout = to
            break
        session_id = payload.get("session_id") or session_id
        if payload.get("subtype") == "error_max_turns":
            hit_max_turns = True
        if payload.get("is_error") and not hit_max_turns:
            is_error = True
            break
        if hit_max_turns or rnd >= MAX_RESPONDER_ROUNDS:
            break
        text = str(payload.get("result", "") or "")
        if "?" not in text:
            break
        parsed, rp_payload = call_responder(attempt, text, spec, token, repo)
        state["responder_rounds"].append({"round": rnd, "timestamp": now_iso(), "decision": parsed, "payload": rp_payload})
        save(state)
        if STOP.is_set():
            state["status"] = "rate_limited"
            save(state)
            return "rate_limited"
        if not parsed.get("needs_answer") or not parsed.get("answer"):
            break
        q += max(1, int(parsed.get("question_count", 1) or 1))
        state["resume_rounds"] += 1
        current = parsed["answer"]
        log(f"[W{worker} RESUME] {run_id} q_total={q}")
    wall = time.monotonic() - t0
    files = snapshot(repo)
    doc_path, pipe_path = pick(files, "doc"), pick(files, "pipeline")
    state.update({"session_id": session_id, "is_error": is_error, "hit_timeout": hit_timeout,
                  "hit_max_turns": hit_max_turns, "questions_count": q, "wall_s": round(wall, 3),
                  "finished_at": now_iso(), "files": files, "doc_path": doc_path, "pipeline_path": pipe_path})
    infra = is_error or not session_id
    state["status"] = "infra_error" if infra else "done"
    save(state)
    log(f"[W{worker} END] {run_id} status={state['status']} q={q} wall={wall:.0f}s doc={doc_path} pipe={pipe_path} files={list(files)}")
    return state["status"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--only", default=None, help="comma-separated run_ids")
    args = ap.parse_args()
    items = schedule()
    (HERE / "schedule.json").write_text(json.dumps(items, indent=2) + "\n", encoding="utf-8")
    if args.only:
        keep = set(args.only.split(","))
        items = [i for i in items if i["run_id"] in keep]
    token = load_token()
    q: "queue.Queue[dict]" = queue.Queue()
    for it in items:
        q.put(it)
    results = {}
    retry = []

    def worker(w):
        while not STOP.is_set():
            try:
                it = q.get_nowait()
            except queue.Empty:
                return
            st = execute(it, w, token)
            with LOCK:
                results[it["run_id"]] = st
                if st == "infra_error":
                    retry.append(it)

    ths = [threading.Thread(target=worker, args=(w,)) for w in range(args.workers)]
    [t.start() for t in ths]
    [t.join() for t in ths]
    if retry and not STOP.is_set():
        log(f"infra retry once: {[i['run_id'] for i in retry]}")
        for it in retry:
            q.put(it)
        retry.clear()
        ths = [threading.Thread(target=worker, args=(w,)) for w in range(args.workers)]
        [t.start() for t in ths]
        [t.join() for t in ths]
    log(f"finished stop={STOP.is_set()} results={results}")
    return 75 if STOP.is_set() else 0


if __name__ == "__main__":
    raise SystemExit(main())
