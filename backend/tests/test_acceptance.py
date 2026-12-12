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


# ---------------------------------------------------------------------------
# v2 structures
# ---------------------------------------------------------------------------
def states_of(r, name):
    return [s["structures"][name] for s in r["steps"]]


def test_t14_linked_list_reversal():
    status, r = trace("t14_reverse_list")
    assert status == 200 and "error" not in r, r.get("error")
    assert r["program_stdout"] == "4 3 2 1 \n"
    states = states_of(r, "head")
    assert not any(s.get("error") for s in states)
    final = next(s["value"] for s in reversed(states) if s["in_scope"])
    assert [n["val"] for n in final["nodes"]] == [4, 3, 2, 1]
    assert final["anchor"] == final["nodes"][0]["id"] and not final["cycle"]
    # while reversing, all 4 nodes stay visible through prev / curr and pointers are labelled
    mid = [s["value"] for s in states if s["in_scope"] and s["value"]["frame_fn"] == "reverseList"]
    assert mid and all(len(v["nodes"]) == 4 for v in mid)
    assert any({"prev", "curr"} <= set(v["pointers"]) for v in mid)
    # never garbage: every value is one of the inputs
    assert all(n["val"] in (1, 2, 3, 4) for s in states if s["in_scope"] for n in s["value"]["nodes"])


def test_t15_bst_whole_tree_with_call_pointer():
    status, r = trace("t15_bst")
    assert status == 200 and "error" not in r, r.get("error")
    assert r["program_stdout"] == "1 2 3 4 6 \n"
    states = states_of(r, "root")
    assert not any(s.get("error") for s in states)  # no foreign `root` from a library (learn.txt #67)
    final = next(s["value"] for s in reversed(states) if s["in_scope"])
    by_id = {n["id"]: n for n in final["nodes"]}
    root = by_id[final["anchor"]]
    assert root["val"] == 4
    assert by_id[root["left"]]["val"] == 2 and by_id[root["right"]]["val"] == 6
    # inside insert()/inorder() the WHOLE tree is shown (anchored at main's root)
    inner = [s["value"] for s in states if s["in_scope"] and s["value"]["frame_fn"] in ("insert", "inorder")]
    assert inner and all(v["anchor"] == final["anchor"] for v in inner if v["nodes"])
    assert any("root" in v["pointers"] and v["pointers"]["root"] != v["anchor"] for v in inner)


def test_t16_graph_bfs():
    status, r = trace("t16_graph_bfs")
    assert status == 200 and "error" not in r, r.get("error")
    assert r["program_stdout"] == "0 1 1 2 3 2 \n"
    final = next(s["value"] for s in reversed(states_of(r, "adj")) if s["in_scope"])
    assert final["format"] == "list" and not final["directed"] and final["nodes"] == list(range(6))
    assert sorted(tuple(sorted((e["u"], e["v"]))) for e in final["edges"]) == [(0, 1), (0, 2), (1, 3), (2, 3), (2, 5), (3, 4), (4, 5)]
    assert any(e["path"] == [0] for e in events(r, "structure_read", "adj"))  # exploring node 0's neighbours


def test_t17_heap_min_order():
    status, r = trace("t17_heap_kth")
    assert status == 200 and "error" not in r
    assert r["program_stdout"] == "7\n"
    heaps = [s["value"] for s in states_of(r, "pq") if s["in_scope"]]
    assert all(h["order"] == "min" for h in heaps)
    for h in heaps:  # every snapshot satisfies the min-heap property
        a = h["items"]
        assert all(a[(i - 1) // 2] <= a[i] for i in range(1, len(a)))
    assert sorted(heaps[-1]["items"]) == [7, 8, 9]


def test_t18_recursion_tree():
    status, r = trace("t18_fib_tree")
    assert status == 200 and "error" not in r
    assert r["program_stdout"] == "3\n"
    final = r["steps"][-1]["structures"]["fib"]["value"]
    nodes = final["nodes"]
    assert len(nodes) == 9 and all(n["state"] == "done" for n in nodes)  # fib(4) makes 9 calls
    by_id = {n["id"]: n for n in nodes}
    root = next(n for n in nodes if n["parent"] is None)
    assert root["args"] == {"n": 4} and root["ret"] == 3
    for n in nodes:  # fib(n) = fib(n-1) + fib(n-2), checked on every inner node
        kids = [c for c in nodes if c["parent"] == n["id"]]
        if n["args"]["n"] >= 2:
            assert sorted(c["args"]["n"] for c in kids) == [n["args"]["n"] - 2, n["args"]["n"] - 1]
            assert n["ret"] == sum(c["ret"] for c in kids)
        else:
            assert not kids and n["ret"] == n["args"]["n"]
    running = [n for s in r["steps"] for n in s["structures"]["fib"]["value"]["nodes"] if n["state"] == "running"]
    assert running  # the executing call is marked while it runs
    assert by_id


def _canon(steps):
    """A trace as text, with memory addresses renamed by first appearance (ASLR moves them)."""
    import json
    import re

    text = json.dumps([{k: s[k] for k in ("line", "locals", "structures", "views", "events", "stdout_so_far")} for s in steps], sort_keys=True)
    names: dict[str, str] = {}
    return re.sub(r"0x[0-9a-f]+", lambda m: names.setdefault(m.group(0), f"@{len(names)}"), text)


@pytest.mark.parametrize("name", ["t2_dp", "t5_twosum", "t15_bst", "t16_graph_bfs"])
def test_traces_are_reproducible(name):
    """Same program + input → same trace. Uninitialised locals used to leak random
    stack bytes (ASLR) into traces and even change their length (learn.txt #76)."""
    a = trace(name)[1]["steps"]
    b = trace(name)[1]["steps"]
    assert len(a) == len(b)
    assert _canon(a) == _canon(b)


def test_uninitialised_locals_are_hidden_until_written():
    status, r = trace("t5_twosum")  # `int n, target;` then `cin >> n >> target;`
    first = r["steps"][0]["locals"]
    assert "n" not in first and "target" not in first
    assert any(s["locals"].get("n") == 4 for s in r["steps"])


def test_redeclared_locals_never_show_the_zero_fill():
    """Each loop iteration's `int x;` and range-for `x` is a fresh variable.

    The compiler zero-fills it (-ftrivial-auto-var-init=zero); that fill must
    not appear as a write `x: 4 -> 0`. The new x stays hidden until the
    program writes it (learn.txt #77).
    """
    _, r = trace("t15_bst")
    main_x = [s["locals"].get("x") for s in r["steps"]
              if len(s["views"]["call_stack"]["frames"]) == 1 and s["line"] in (32, 33, 34, 38)]
    shown = [x for x in main_x if x is not None]
    assert 0 not in shown
    assert shown == [4, 2, 6, 1, 3] + [1, 1, 2, 2, 3, 3, 4, 4, 6, 6]
    writes = [e for s in r["steps"] for e in s["events"] if e["kind"] == "var_write" and e.get("name") == "x"]
    assert all(e["new"] != 0 and e["old"] is None for e in writes)


def test_t7_timeout_truncates():
    status, r = trace("t7_timeout")
    assert status == 200
    assert r["truncated"] and r["truncation_reason"] == "timeout"
    assert r["error"]["phase"] == "run" and "Time limit" in r["error"]["message"]
    assert 0 < len(r["steps"]) <= 300
