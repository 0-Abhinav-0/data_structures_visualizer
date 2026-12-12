"""Sandbox isolation checks — only meaningful against the real Docker sandbox.

    TRACELAB_EXECUTOR=docker pytest tests/test_sandbox.py
"""
import os
from pathlib import Path

import pytest

from app.schema import TraceRequest
from app.service import run_trace

pytestmark = pytest.mark.skipif(os.environ.get("TRACELAB_EXECUTOR") != "docker",
                                reason="isolation is only enforced by the docker executor")

ESCAPE = (Path(__file__).resolve().parents[2] / "examples" / "sandbox_escape.cpp").read_text(encoding="utf-8")


def test_escape_attempts_are_blocked_and_trace_still_completes():
    status, r = run_trace(TraceRequest(source=ESCAPE, limits={"max_steps": 40}))
    assert status == 200, r
    out = r["program_stdout"]
    assert "uid=10001" in out  # non-root
    for probe in ("write /etc", "write tracer", "write job", "network"):
        assert f"{probe}: blocked" in out, out
    forks = int(out.split("forks before limit:")[1].split()[0])
    assert forks < 64  # --pids-limit
    # zombies from the plain run must not starve the traced run (--init reaps them)
    assert r["steps"] and "error" not in r


def test_memory_bomb_is_contained():
    src = ("#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n"
           "    vector<long long> v(4000000000LL / 8 * 8);\n    cout << v.size() << endl;\n    return 0;\n}\n")
    status, r = run_trace(TraceRequest(source=src, limits={"memory_mb": 64}))
    assert status == 200, r
    assert r["exit_code"] != 0  # bad_alloc → abort, not 4 GB of host memory
    assert r.get("error", {}).get("phase") == "run"
