"""Dump a trace to the terminal — the Phase 1 schema check, no UI needed.

    python cli.py ../examples/t1_array.json            # readable step dump
    python cli.py ../examples/t2_dp.json --json out.json
    python cli.py ../examples/t2_dp.json --steps 0:20  # slice

An example file is a TraceRequest with "source_file" (path relative to the
example) instead of "source", and optionally "stdin_file".
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from app.schema import TraceRequest
from app.service import run_trace


def load_request(path: Path) -> TraceRequest:
    data = json.loads(path.read_text(encoding="utf-8"))
    if "source_file" in data:
        data["source"] = (path.parent / data.pop("source_file")).read_text(encoding="utf-8")
    if "stdin_file" in data:
        data["stdin"] = (path.parent / data.pop("stdin_file")).read_text(encoding="utf-8")
    data.pop("description", None)
    data.pop("expect", None)
    return TraceRequest.model_validate(data)


def short(v, n=60) -> str:
    s = json.dumps(v, default=str)
    return s if len(s) <= n else s[: n - 1] + "…"


def dump(req: TraceRequest, resp: dict, sl: slice) -> None:
    src = req.source.split("\n")
    print(f"$ {resp['command']}")
    if resp.get("error"):
        print(f"!! {resp['error']['phase']} error: {resp['error']['message']}")
    print(f"steps={len(resp['steps'])} truncated={resp['truncated']}"
          f"{' (' + resp.get('truncation_reason', '') + ')' if resp['truncated'] else ''}"
          f" exit_code={resp.get('exit_code')}")
    for st in resp["steps"][sl]:
        code = src[st["line"] - 1].strip() if 0 < st["line"] <= len(src) else ""
        print(f"\n#{st['step']:<4} L{st['line']:<3} {code}")
        if st["locals"]:
            print("      locals  " + ", ".join(f"{k}={short(v, 40)}" for k, v in st["locals"].items()))
        for name, s in st["structures"].items():
            val = short(s["value"], 90) if s["in_scope"] else "— not in scope —"
            if s.get("error"):
                val = "ERROR " + s["error"]
            print(f"      {s['type']:<8} {name} = {val}")
        cs = st["views"].get("call_stack")
        if cs:
            print("      stack   " + " > ".join(
                f"{f['fn_name']}#{f['frame_id']}({','.join(f'{k}={short(v, 12)}' for k, v in f['args'].items())})"
                for f in cs["frames"]))
        bt = st["views"].get("backtrack_path")
        if bt:
            print(f"      path    {short(bt['path'])} ({bt['last_action']})")
        if st["stdout_so_far"]:
            print(f"      stdout  {short(st['stdout_so_far'])}")
        for e in st["events"]:
            body = {k: v for k, v in e.items() if k != "kind"}
            print(f"      · {e['kind']:<15} {short(body, 100)}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("example", type=Path)
    ap.add_argument("--json", type=Path, help="write the full TraceResponse JSON here")
    ap.add_argument("--steps", default=":", help="python-style slice, e.g. 0:30")
    ap.add_argument("--quiet", action="store_true")
    args = ap.parse_args()

    req = load_request(args.example)
    status, resp = run_trace(req)
    if args.json:
        args.json.write_text(json.dumps(resp, indent=1), encoding="utf-8")
    if not args.quiet:
        a, _, b = args.steps.partition(":")
        dump(req, resp, slice(int(a) if a else None, int(b) if b else None))
    return 0 if status == 200 else 1


if __name__ == "__main__":
    sys.exit(main())
