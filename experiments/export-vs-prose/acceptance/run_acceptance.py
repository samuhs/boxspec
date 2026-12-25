#!/usr/bin/env python3
"""Black-box HTTP acceptance test suite for BoxSpec examples/orders.

Frozen BEFORE any agent run. Derives strictly from examples/orders and the
shared runtime contract in inputs/wrapper.md.
Usage:
  python acceptance/run_acceptance.py <repo_dir> [--out <json_path>]
"""
from __future__ import annotations

import argparse
import http.server
import json
import os
import signal
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path
from typing import Any

import httpx
import jwt

ORDERS_PORT = 8080
STOCK_PORT = 8081
ORDERS_URL = f"http://127.0.0.1:{ORDERS_PORT}"
STOCK_URL = f"http://127.0.0.1:{STOCK_PORT}"
JWT_SECRET = "dev-jwt-secret"
STOCK_API_KEY = "dev-stock-key"
DEAD_STOCK_URL = "http://127.0.0.1:18999"
MOCK_STOCK_PORT = 18888
MOCK_STOCK_URL = f"http://127.0.0.1:{MOCK_STOCK_PORT}"


def make_jwt(sub: str = "test-user") -> str:
    now = int(time.time())
    payload = {"sub": sub, "iat": now, "exp": now + 3600}
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def wait_port(port: int, timeout: float = 45.0, proc: subprocess.Popen | None = None) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if proc is not None and proc.poll() is not None:
            return False
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=0.5):
                return True
        except OSError:
            time.sleep(0.25)
    return False


def wait_ports_closed(ports: list[int], timeout: float = 10.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        open_any = False
        for port in ports:
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=0.2):
                    open_any = True
            except OSError:
                pass
        if not open_any:
            return
        time.sleep(0.2)


def kill_port_holders(ports: list[int]) -> None:
    for port in ports:
        try:
            res = subprocess.run(
                ["fuser", "-k", f"{port}/tcp"],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=3,
            )
            _ = res
        except Exception:
            pass


def start_services(
    repo_dir: Path,
    extra_env: dict[str, str],
    log_path: Path,
    need_stock_port: bool = True,
    startup_timeout: float = 45.0,
) -> tuple[subprocess.Popen | None, bool, str]:
    start_sh = repo_dir / "start.sh"
    if not start_sh.exists():
        return None, False, "start.sh missing"
    if not os.access(start_sh, os.X_OK):
        try:
            start_sh.chmod(start_sh.stat().st_mode | 0o111)
        except OSError as e:
            return None, False, f"start.sh not executable: {e}"

    env = os.environ.copy()
    env.update(
        {
            "ORDERS_PORT": str(ORDERS_PORT),
            "STOCK_PORT": str(STOCK_PORT),
            "STOCK_API_URL": STOCK_URL,
            "STOCK_API_KEY": STOCK_API_KEY,
            "JWT_SECRET": JWT_SECRET,
        }
    )
    env.update(extra_env)

    log_f = open(log_path, "w", encoding="utf-8", errors="replace")
    proc = subprocess.Popen(
        ["bash", str(start_sh)],
        cwd=str(repo_dir),
        env=env,
        stdout=log_f,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )
    proc._boxspec_log_f = log_f  # type: ignore[attr-defined]

    ok_orders = wait_port(ORDERS_PORT, timeout=startup_timeout, proc=proc)
    ok_stock = True
    if ok_orders and need_stock_port:
        ok_stock = wait_port(STOCK_PORT, timeout=max(5.0, startup_timeout / 2), proc=proc)
    # Give frameworks a moment to finish route registration
    if ok_orders:
        time.sleep(0.5)

    ok = ok_orders and ok_stock
    detail = "ok"
    if not ok:
        rc = proc.poll()
        try:
            log_tail = log_path.read_text(encoding="utf-8", errors="replace")[-1200:]
        except Exception:
            log_tail = ""
        detail = f"orders_up={ok_orders} stock_up={ok_stock} rc={rc} log_tail={log_tail!r}"
    return proc, ok, detail


def stop_services(proc: subprocess.Popen | None) -> None:
    if proc is not None:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
        except ProcessLookupError:
            pass
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            try:
                os.killpg(os.getpgid(proc.pid), signal.SIGKILL)
            except ProcessLookupError:
                pass
            try:
                proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                pass
        log_f = getattr(proc, "_boxspec_log_f", None)
        if log_f is not None:
            try:
                log_f.close()
            except Exception:
                pass
    wait_ports_closed([ORDERS_PORT, STOCK_PORT], timeout=4.0)
    kill_port_holders([ORDERS_PORT, STOCK_PORT])
    wait_ports_closed([ORDERS_PORT, STOCK_PORT], timeout=3.0)


class MockStockState:
    def __init__(self) -> None:
        self.calls: list[dict[str, Any]] = []
        self.lock = threading.Lock()


def make_mock_handler(state: MockStockState):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            api_key = self.headers.get("X-API-Key")
            with state.lock:
                state.calls.append({"path": self.path, "api_key": api_key, "ts": time.time()})
            if self.path == "/stock/SKU-SLOW":
                time.sleep(2.5)
                body = json.dumps({"sku": "SKU-SLOW", "available": 5}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                try:
                    self.wfile.write(body)
                except BrokenPipeError:
                    pass
                return
            if self.path == "/stock/SKU-MOCK":
                if api_key != STOCK_API_KEY:
                    body = json.dumps({"error": "unauthorized"}).encode("utf-8")
                    self.send_response(401)
                else:
                    body = json.dumps({"sku": "SKU-MOCK", "available": 5}).encode("utf-8")
                    self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            body = json.dumps({"error": "not found"}).encode("utf-8")
            self.send_response(404)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format: str, *args: Any) -> None:
            return

    return Handler


def run_suite(repo_dir: Path, log_dir: Path) -> dict[str, Any]:
    log_dir.mkdir(parents=True, exist_ok=True)
    tests: list[dict[str, Any]] = []
    token = make_jwt()
    auth_headers = {"Authorization": f"Bearer {token}"}
    api_key_headers = {"X-API-Key": STOCK_API_KEY}

    def record(tid: str, name: str, passed: bool, detail: str = "") -> None:
        tests.append({"id": tid, "name": name, "passed": bool(passed), "detail": detail[:500]})

    ALL_IDS = [
        ("T01", "GET /health returns 200 with string status without auth"),
        ("T02", "GET /stock/{sku} rejects missing API key (401/403)"),
        ("T03", "GET /stock/SKU-IN-STOCK returns sku & available==10"),
        ("T04", "GET /stock/SKU-OUT-OF-STOCK returns sku & available==0"),
        ("T05", "GET /stock/SKU-UNKNOWN returns 404"),
        ("T06", "POST /orders rejects missing Bearer JWT (401/403)"),
        ("T07", "POST /orders creates order with valid stock and returns order_id"),
        ("T08", "POST /orders accepts optional coupon field"),
        ("T09", "GET /orders/{order_id} returns status in {recebido, pago, cancelado}"),
        ("T10", "GET /orders/{order_id} rejects missing Bearer JWT (401/403)"),
        ("T11", "POST /orders returns 409 when stock is insufficient"),
        ("T12", "POST /orders returns 422 on invalid quantity (<=0)"),
        ("T13", "POST /orders returns 503 when stock-api is unreachable"),
        ("T14", "orders-api calls stock-api GET /stock/{sku} with X-API-Key"),
        ("T15", "orders-api times out (~1s) and returns 503 when stock-api is slow"),
    ]

    # Ensure ports are clean first
    kill_port_holders([ORDERS_PORT, STOCK_PORT])
    wait_ports_closed([ORDERS_PORT, STOCK_PORT], timeout=3.0)

    # Phase 1: default stack
    proc, ok, start_detail = start_services(repo_dir, {}, log_dir / "phase1_start.log")
    created_order_id: str | None = None
    try:
        if not ok:
            for tid, name in ALL_IDS:
                record(tid, name, False, f"phase1 startup failed: {start_detail}")
            return finalize(tests, startup_ok=False, startup_detail=start_detail)

        with httpx.Client(timeout=5.0) as client:
            # T01
            try:
                r = client.get(f"{ORDERS_URL}/health")
                data = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
                ok1 = r.status_code == 200 and isinstance(data.get("status"), str) and len(data["status"]) > 0
                record("T01", ALL_IDS[0][1], ok1, f"status={r.status_code} body={r.text[:160]}")
            except Exception as e:
                record("T01", ALL_IDS[0][1], False, repr(e))

            # T02
            try:
                r = client.get(f"{STOCK_URL}/stock/SKU-IN-STOCK")
                record("T02", ALL_IDS[1][1], r.status_code in (401, 403), f"status={r.status_code} body={r.text[:160]}")
            except Exception as e:
                record("T02", ALL_IDS[1][1], False, repr(e))

            # T03
            try:
                r = client.get(f"{STOCK_URL}/stock/SKU-IN-STOCK", headers=api_key_headers)
                data = r.json()
                ok3 = (
                    r.status_code == 200
                    and data.get("sku") == "SKU-IN-STOCK"
                    and type(data.get("available")) is int
                    and data.get("available") == 10
                )
                record("T03", ALL_IDS[2][1], ok3, f"status={r.status_code} body={r.text[:160]}")
            except Exception as e:
                record("T03", ALL_IDS[2][1], False, repr(e))

            # T04
            try:
                r = client.get(f"{STOCK_URL}/stock/SKU-OUT-OF-STOCK", headers=api_key_headers)
                data = r.json()
                ok4 = (
                    r.status_code == 200
                    and data.get("sku") == "SKU-OUT-OF-STOCK"
                    and type(data.get("available")) is int
                    and data.get("available") == 0
                )
                record("T04", ALL_IDS[3][1], ok4, f"status={r.status_code} body={r.text[:160]}")
            except Exception as e:
                record("T04", ALL_IDS[3][1], False, repr(e))

            # T05
            try:
                r = client.get(f"{STOCK_URL}/stock/SKU-UNKNOWN", headers=api_key_headers)
                record("T05", ALL_IDS[4][1], r.status_code == 404, f"status={r.status_code} body={r.text[:160]}")
            except Exception as e:
                record("T05", ALL_IDS[4][1], False, repr(e))

            # T06
            try:
                r = client.post(f"{ORDERS_URL}/orders", json={"sku": "SKU-IN-STOCK", "quantity": 1})
                record("T06", ALL_IDS[5][1], r.status_code in (401, 403), f"status={r.status_code} body={r.text[:160]}")
            except Exception as e:
                record("T06", ALL_IDS[5][1], False, repr(e))

            # T07
            try:
                r = client.post(
                    f"{ORDERS_URL}/orders",
                    headers=auth_headers,
                    json={"sku": "SKU-IN-STOCK", "quantity": 2},
                )
                data = r.json() if r.status_code in (200, 201) else {}
                oid = data.get("order_id")
                ok7 = r.status_code in (200, 201) and isinstance(oid, str) and len(oid) > 0
                if ok7:
                    created_order_id = oid
                record("T07", ALL_IDS[6][1], ok7, f"status={r.status_code} body={r.text[:160]}")
            except Exception as e:
                record("T07", ALL_IDS[6][1], False, repr(e))

            # T08
            try:
                r = client.post(
                    f"{ORDERS_URL}/orders",
                    headers=auth_headers,
                    json={"sku": "SKU-IN-STOCK", "quantity": 1, "coupon": "SAVE10"},
                )
                data = r.json() if r.status_code in (200, 201) else {}
                ok8 = r.status_code in (200, 201) and isinstance(data.get("order_id"), str) and len(data["order_id"]) > 0
                record("T08", ALL_IDS[7][1], ok8, f"status={r.status_code} body={r.text[:160]}")
            except Exception as e:
                record("T08", ALL_IDS[7][1], False, repr(e))

            # T09
            if created_order_id:
                try:
                    r = client.get(f"{ORDERS_URL}/orders/{created_order_id}", headers=auth_headers)
                    data = r.json() if r.status_code == 200 else {}
                    ok9 = r.status_code == 200 and data.get("status") in {"recebido", "pago", "cancelado"}
                    record("T09", ALL_IDS[8][1], ok9, f"status={r.status_code} body={r.text[:160]}")
                except Exception as e:
                    record("T09", ALL_IDS[8][1], False, repr(e))
            else:
                record("T09", ALL_IDS[8][1], False, "skipped: no order_id from T07")

            # T10
            try:
                oid_probe = created_order_id or "probe-id"
                r = client.get(f"{ORDERS_URL}/orders/{oid_probe}")
                record("T10", ALL_IDS[9][1], r.status_code in (401, 403), f"status={r.status_code} body={r.text[:160]}")
            except Exception as e:
                record("T10", ALL_IDS[9][1], False, repr(e))

            # T11
            try:
                r = client.post(
                    f"{ORDERS_URL}/orders",
                    headers=auth_headers,
                    json={"sku": "SKU-OUT-OF-STOCK", "quantity": 1},
                )
                record("T11", ALL_IDS[10][1], r.status_code == 409, f"status={r.status_code} body={r.text[:160]}")
            except Exception as e:
                record("T11", ALL_IDS[10][1], False, repr(e))

            # T12
            try:
                r = client.post(
                    f"{ORDERS_URL}/orders",
                    headers=auth_headers,
                    json={"sku": "SKU-IN-STOCK", "quantity": 0},
                )
                record("T12", ALL_IDS[11][1], r.status_code == 422, f"status={r.status_code} body={r.text[:160]}")
            except Exception as e:
                record("T12", ALL_IDS[11][1], False, repr(e))
    finally:
        stop_services(proc)

    # Phase 2: dead stock-api -> 503
    proc2, ok2, d2 = start_services(
        repo_dir,
        {"STOCK_API_URL": DEAD_STOCK_URL},
        log_dir / "phase2_dead.log",
        need_stock_port=False,
        startup_timeout=25.0,
    )
    try:
        if not ok2:
            record("T13", ALL_IDS[12][1], False, f"phase2 startup failed: {d2}")
        else:
            with httpx.Client(timeout=5.0) as client:
                try:
                    r = client.post(
                        f"{ORDERS_URL}/orders",
                        headers=auth_headers,
                        json={"sku": "SKU-IN-STOCK", "quantity": 1},
                    )
                    record("T13", ALL_IDS[12][1], r.status_code == 503, f"status={r.status_code} body={r.text[:160]}")
                except Exception as e:
                    record("T13", ALL_IDS[12][1], False, repr(e))
    finally:
        stop_services(proc2)

    # Phase 3: mock stock-api for header/path contract + timeout
    state = MockStockState()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", MOCK_STOCK_PORT), make_mock_handler(state))
    thr = threading.Thread(target=server.serve_forever, daemon=True)
    thr.start()
    proc3, ok3, d3 = start_services(
        repo_dir,
        {"STOCK_API_URL": MOCK_STOCK_URL},
        log_dir / "phase3_mock.log",
        need_stock_port=False,
        startup_timeout=25.0,
    )
    try:
        if not ok3:
            record("T14", ALL_IDS[13][1], False, f"phase3 startup failed: {d3}")
            record("T15", ALL_IDS[14][1], False, f"phase3 startup failed: {d3}")
        else:
            with httpx.Client(timeout=5.0) as client:
                # T14
                try:
                    r = client.post(
                        f"{ORDERS_URL}/orders",
                        headers=auth_headers,
                        json={"sku": "SKU-MOCK", "quantity": 1},
                    )
                    with state.lock:
                        mock_calls = [c for c in state.calls if c["path"] == "/stock/SKU-MOCK"]
                    saw_key = any(c["api_key"] == STOCK_API_KEY for c in mock_calls)
                    ok14 = r.status_code in (200, 201) and saw_key
                    record(
                        "T14",
                        ALL_IDS[13][1],
                        ok14,
                        f"status={r.status_code} calls={len(mock_calls)} saw_key={saw_key} body={r.text[:120]}",
                    )
                except Exception as e:
                    record("T14", ALL_IDS[13][1], False, repr(e))

                # T15
                try:
                    t0 = time.monotonic()
                    r = client.post(
                        f"{ORDERS_URL}/orders",
                        headers=auth_headers,
                        json={"sku": "SKU-SLOW", "quantity": 1},
                    )
                    elapsed = time.monotonic() - t0
                    with state.lock:
                        slow_calls = [c for c in state.calls if c["path"] == "/stock/SKU-SLOW"]
                    ok15 = r.status_code == 503 and elapsed <= 2.3 and len(slow_calls) >= 1
                    record(
                        "T15",
                        ALL_IDS[14][1],
                        ok15,
                        f"status={r.status_code} elapsed={elapsed:.2f}s slow_calls={len(slow_calls)} body={r.text[:100]}",
                    )
                except Exception as e:
                    record("T15", ALL_IDS[14][1], False, repr(e))
    finally:
        stop_services(proc3)
        server.shutdown()
        server.server_close()

    return finalize(tests, startup_ok=True, startup_detail="ok")


def finalize(tests: list[dict[str, Any]], startup_ok: bool, startup_detail: str) -> dict[str, Any]:
    passed = sum(1 for t in tests if t["passed"])
    total = len(tests)
    return {
        "startup_ok": startup_ok,
        "startup_detail": startup_detail[:500],
        "passed": passed,
        "total": total,
        "score": round(passed / total, 4) if total else 0.0,
        "tests": tests,
    }


def main() -> int:
    global ORDERS_PORT, STOCK_PORT, ORDERS_URL, STOCK_URL, DEAD_STOCK_URL, MOCK_STOCK_PORT, MOCK_STOCK_URL
    ap = argparse.ArgumentParser()
    ap.add_argument("repo_dir", type=Path)
    ap.add_argument("--out", type=Path, default=None)
    ap.add_argument("--log-dir", type=Path, default=None)
    ap.add_argument("--orders-port", type=int, default=ORDERS_PORT)
    ap.add_argument("--stock-port", type=int, default=STOCK_PORT)
    ap.add_argument("--mock-port", type=int, default=MOCK_STOCK_PORT)
    ap.add_argument("--dead-port", type=int, default=18999)
    args = ap.parse_args()

    ORDERS_PORT = args.orders_port
    STOCK_PORT = args.stock_port
    ORDERS_URL = f"http://127.0.0.1:{ORDERS_PORT}"
    STOCK_URL = f"http://127.0.0.1:{STOCK_PORT}"
    DEAD_STOCK_URL = f"http://127.0.0.1:{args.dead_port}"
    MOCK_STOCK_PORT = args.mock_port
    MOCK_STOCK_URL = f"http://127.0.0.1:{MOCK_STOCK_PORT}"

    log_dir = args.log_dir or (args.repo_dir / ".acceptance_logs")
    res = run_suite(args.repo_dir.resolve(), log_dir)
    text = json.dumps(res, indent=2, ensure_ascii=False)
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(text + "\n", encoding="utf-8")
    print(json.dumps({"startup_ok": res["startup_ok"], "passed": res["passed"], "total": res["total"], "score": res["score"]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
