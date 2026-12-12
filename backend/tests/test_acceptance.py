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


def final_value(r, name):
    vals = [s["structures"][name]["value"] for s in r["steps"] if s["structures"][name]["in_scope"]]
    return vals[-1] if vals else None


def test_t8_bfs_queue_and_grid():
    status, r = trace("t8_bfs_grid")
    assert status == 200 and "error" not in r, r.get("error")
    assert r["program_stdout"] == "4\n"
    pushes = events(r, "queue_push", "q")
    pops = events(r, "queue_pop", "q")
    assert len(pushes) == len(pops) == 7  # every reachable open cell enters and leaves once
    assert pushes[0]["value"] == [0, 0]  # pair<int,int> arrives as a 2-element list
    assert final_value(r, "q") == []
    assert final_value(r, "grid") == [[".", ".", "#"], ["#", ".", "."], [".", ".", "."]]  # vector<string> as a char grid
    assert final_value(r, "vis") == [[True, True, False], [False, True, True], [True, True, True]]
    # dist is reachable for the distance overlay through Watch
    assert any(s["locals"].get("dist") == [[0, 1, -1], [-1, 2, 3], [4, 3, 4]] for s in r["steps"])


def test_t9_string_and_hash_set():
    """Also the regression test for std::string inside the Docker sandbox (gdb without gdb.LazyString)."""
    status, r = trace("t9_longest_substring")
    assert status == 200 and "error" not in r, r.get("error")
    assert r["program_stdout"] == "3\n"
    assert final_value(r, "s") == "abcabb"
    inserted = [e["key"] for e in events(r, "map_insert", "seen")]
    erased = [e["key"] for e in events(r, "map_erase", "seen")]
    assert inserted[:3] == ["a", "b", "c"] and erased[0] == "a"
    lookups = events(r, "map_lookup", "seen")
    assert any(e["found"] for e in lookups) and any(not e["found"] for e in lookups)
    assert any(e["path"] == [0] for e in events(r, "structure_read", "s"))


def test_t10_dp_1d_tabulation():
    status, r = trace("t10_climb_stairs")
    assert status == 200 and "error" not in r
    assert final_value(r, "dp") == [1, 1, 2, 3, 5, 8, 13]
    assert [e["path"] for e in events(r, "structure_write", "dp")] == [[i] for i in range(7)]
    reads = {tuple(e["path"]) for e in events(r, "structure_read", "dp")}
    assert {(0,), (1,), (4,), (5,)} <= reads  # dp[i-1], dp[i-2] are seen as reads


def test_t11_dp_2d_tabulation():
    status, r = trace("t11_unique_paths")
    assert status == 200 and "error" not in r
    assert final_value(r, "dp") == [[1, 1, 1, 1], [1, 2, 3, 4], [1, 3, 6, 10]]
    assert r["program_stdout"] == "10\n"


def test_t12_ordered_map():
    status, r = trace("t12_char_freq")
    assert status == 200 and "error" not in r, r.get("error")
    assert r["program_stdout"] == "a appears 3 times\n2\n"
    keys_over_time = [[k for k, _ in s["structures"]["freq"]["value"]] for s in r["steps"] if s["structures"]["freq"]["in_scope"]]
    assert all(ks == sorted(ks) for ks in keys_over_time)  # std::map stays sorted
    assert [e["key"] for e in events(r, "map_erase", "freq")] == ["b"]
    assert final_value(r, "freq") == [["a", 3], ["n", 2]]
    assert final_value(r, "word") == "banana"


def test_t13_n_queens_views():
    status, r = trace("t13_n_queens")
    assert status == 200 and "error" not in r, r.get("error")
    assert r["program_stdout"] == "2\n"  # 4-queens has 2 solutions
    replaces = events(r, "path_replace")
    assert replaces and all(isinstance(e["index"], int) for e in replaces)
    placed = [e for e in replaces if e["old"] == -1]
    undone = [e for e in replaces if e["new"] == -1]
    assert placed and undone  # every placement is undone again by backtracking
    assert r["steps"][-1]["views"]["backtrack_path"]["path"] == [-1, -1, -1, -1]
    assert all(s["views"]["backtrack_path"]["in_scope"] for s in r["steps"])  # global: always visible
    # include filter: only main/solve cards, but depth counts the hidden safe() calls
    shown = {f["fn_name"] for s in r["steps"] for f in s["views"]["call_stack"]["frames"]}
    assert shown == {"main", "solve"}
    assert any(s["views"]["call_stack"]["depth"] > len(s["views"]["call_stack"]["frames"]) for s in r["steps"])
    # safe() returns are still reported
    assert {e["return_value"] for e in events(r, "frame_pop")} >= {True, False}


def test_t4_path_scope():
    status, r = trace("t4_subsets")
    bt = [s["views"]["backtrack_path"] for s in r["steps"]]
    assert bt[0]["in_scope"] is False  # `path` is declared later in main
    # in scope wherever it changes (the very last step may be after its destructor ran,
    # which is correctly reported as out of scope, see learn.txt #12)
    changing = [s for s in r["steps"] if any(e["kind"].startswith("path_") for e in s["events"])]
    assert changing and all(s["views"]["backtrack_path"]["in_scope"] for s in changing)


def test_t7_timeout_truncates():
    status, r = trace("t7_timeout")
    assert status == 200
    assert r["truncated"] and r["truncation_reason"] == "timeout"
    assert r["error"]["phase"] == "run" and "Time limit" in r["error"]["message"]
    assert 0 < len(r["steps"]) <= 300
