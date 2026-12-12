"""Spec §7 acceptance tests T1–T7, end to end through the real tracer.

Needs g++ + gdb. Runs with whichever executor TRACELAB_EXECUTOR selects;
skipped entirely when TRACELAB_EXECUTOR is unset (CI without a sandbox).
    TRACELAB_EXECUTOR=local pytest      # dev machine, no isolation
    TRACELAB_EXECUTOR=docker pytest     # real sandbox
"""
import os
from pathlib import Path

import pytest

from cli import load_request
from app.service import run_trace

EXAMPLES = Path(__file__).resolve().parents[2] / "examples"

pytestmark = pytest.mark.skipif(
    "TRACELAB_EXECUTOR" not in os.environ, reason="set TRACELAB_EXECUTOR=local|docker to run the tracer"
)


def trace(name):
    status, resp = run_trace(load_request(EXAMPLES / f"{name}.json"))
    return status, resp


def events(resp, kind, name=None):
    return [e for s in resp["steps"] for e in s["events"] if e["kind"] == kind and (name is None or e.get("name") == name)]


def test_t1_array():
    status, r = trace("t1_array")
    assert status == 200 and "error" not in r
    seq = []
    for s in r["steps"]:
        v = s["structures"]["arr"]["value"]
        if s["structures"]["arr"]["in_scope"] and (not seq or seq[-1] != v):
            seq.append(v)
    assert seq == [[2, 4, 6], [4, 4, 6], [4, 8, 6], [4, 8, 12]]
    assert [e["path"] for e in events(r, "structure_write", "arr")] == [[0], [1], [2]]
    assert r["steps"][-1]["stdout_so_far"] == "4 8 12\n"
    assert all(set(s) == {"step", "line", "file", "stdout_so_far", "stderr_so_far", "locals",
                          "structures", "views", "events"} for s in r["steps"])


def test_t2_dp_memo_with_call_stack():
    status, r = trace("t2_dp")
    assert status == 200 and "error" not in r
    assert r["program_stdout"] == "210\n"
    final_dp = None
    for s in r["steps"]:
        if s["structures"]["dp"]["in_scope"]:
            final_dp = s["structures"]["dp"]["value"]
    assert final_dp[2][3] == 210
    assert any(e["hit"] for e in events(r, "structure_read", "dp")), "expected memo cache hits"
    pushes = [e for e in events(r, "frame_push") if e["frame"]["fn_name"] == "f"]
    pops = events(r, "frame_pop")
    assert len(pushes) >= 10 and len({e["frame"]["frame_id"] for e in pushes}) == len(pushes)
    assert any(e["return_value"] == 210 for e in pops)
    assert max(s["views"]["call_stack"]["depth"] for s in r["steps"]) == 5  # main > maximumPoints > f > f > f
    assert all(s["structures"]["mat"]["in_scope"] is False or len(s["structures"]["mat"]["value"]) == 3
               for s in r["steps"])


def test_t3_stack():
    status, r = trace("t3_stack")
    assert status == 200
    ev = [(e["kind"], e["value"]) for e in events(r, "stack_push") + events(r, "stack_pop")]
    assert ev == [("stack_push", 1), ("stack_push", 2), ("stack_pop", 2)]
    seq = []
    for s in r["steps"]:
        st = s["structures"]["st"]
        if st["in_scope"] and (not seq or seq[-1] != st["value"]):
            seq.append(st["value"])
    assert seq == [[], [1], [1, 2], [1]]


def test_t4_backtracking():
    status, r = trace("t4_subsets")
    assert status == 200
    assert len(events(r, "path_push")) == 7 and len(events(r, "path_pop")) == 7
    assert max(s["views"]["backtrack_path"]["depth"] for s in r["steps"]) == 3
    assert max(s["views"]["call_stack"]["depth"] for s in r["steps"]) == 5  # main + dfs x4
    assert r["program_stdout"].count("[") == 8


def test_t5_hash_map():
    status, r = trace("t5_twosum")
    assert status == 200
    inserts = events(r, "map_insert", "seen")
    assert [(e["key"], e["value"]) for e in inserts] == [(2, 0)]
    lookups = events(r, "map_lookup", "seen")
    assert any(e["found"] and e["key"] == 2 for e in lookups)
    assert any(not e["found"] and e["key"] == 7 for e in lookups)
    assert r["program_stdout"] == "0 1\n"


def test_t6_mismatch_never_executes():
    status, r = trace("t6_mismatch")
    assert status == 422
    assert r["error"]["phase"] == "validate" and r["steps"] == []


def test_t7_timeout_truncates():
    status, r = trace("t7_timeout")
    assert status == 200
    assert r["truncated"] and r["truncation_reason"] == "timeout"
    assert r["error"]["phase"] == "run" and "Time limit" in r["error"]["message"]
    assert 0 < len(r["steps"]) <= 300
