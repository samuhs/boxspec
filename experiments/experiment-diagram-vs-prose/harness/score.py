#!/usr/bin/env python3
"""Frozen fidelity scorer for boxspec #87 (experiment diagram export vs prose).

Usage: score.py <scenario_id> <doc_path|-> <pipeline_path|->
Prints JSON: {"items": {id: 0/1}, "satisfied": n, "total": n, "fidelity": float}.

Rules (frozen before any run; see checklists/<scenario>.json):
- Text is normalized: NFKC, lowercase, markdown emphasis/backticks removed, unicode
  dashes -> '-', the symbols for >=, <=, plus-minus spelled out, whitespace collapsed.
- An "all" requirement: every regex matches. A "none" requirement: no regex matches.
- Scope "doc": the to-doc file. Scope "pipeline": the pipeline file. Scope "both": both files concatenated.
- Missing file => every item scoped to it fails (except "none"-only items, which also fail: a missing
  deliverable is not a faithful delivery).
"""
from __future__ import annotations
import json, re, sys, unicodedata
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent


def norm(s: str) -> str:
    s = unicodedata.normalize("NFKC", s)
    s = s.replace("\u2265", ">=").replace("\u2264", "<=").replace("\u00b1", "+/-")
    s = s.replace("\u2013", "-").replace("\u2014", "-").replace("\u2212", "-")
    s = s.replace("**", "").replace("__", "").replace("`", "")
    s = s.lower()
    return re.sub(r"\s+", " ", s).strip()


def read(p: str) -> str | None:
    if p == "-" or not Path(p).is_file():
        return None
    return Path(p).read_text(encoding="utf-8", errors="replace")


def score(scenario: str, doc: str | None, pipe: str | None) -> dict:
    spec = json.loads((HERE / "checklists" / f"{scenario}.json").read_text(encoding="utf-8"))
    nd = norm(doc) if doc is not None else None
    np_ = norm(pipe) if pipe is not None else None
    items = {}
    for it in spec["items"]:
        scope = it["scope"]
        if scope == "doc":
            text = nd
        elif scope == "pipeline":
            text = np_
        else:
            text = None if (nd is None and np_ is None) else ((nd or "") + " || " + (np_ or ""))
        ok = text is not None
        if ok:
            ok = all(re.search(rx, text) for rx in it.get("all", []))
        if ok:
            ok = not any(re.search(rx, text) for rx in it.get("none", []))
        items[it["id"]] = int(ok)
    sat = sum(items.values())
    return {"scenario": scenario, "items": items, "satisfied": sat, "total": len(items),
            "fidelity": sat / len(items), "doc_found": doc is not None, "pipeline_found": pipe is not None}


if __name__ == "__main__":
    print(json.dumps(score(sys.argv[1], read(sys.argv[2]), read(sys.argv[3])), indent=2, ensure_ascii=False))
