"""Event derivation from raw snapshots — no gdb needed."""
from app.postprocess import build_steps, diff_queue, diff_stack, normalize, path_events
from app.schema import StructureHint, StructureType, TraceRequest


def raw(line, frames, structures=None, **kw):
    d = {"line": line, "frames": frames, "popped": [], "structures": structures or {}, "paths": {},
         "watch": {}, "reads": [], "lookups": [], "stdout": "", "stderr": ""}
    d.update(kw)
    return d


def frame(fid, fn="main", line=1, **locs):
    return {"id": fid, "fn": fn, "line": line, "args": {}, "locals": locs}


def req(structures=(), views=()):
    return TraceRequest(source="int main(){}", structures=list(structures), views=list(views))


def test_stack_and_queue_diffs():
    assert diff_stack("st", [1], [1, 2]) == [{"kind": "stack_push", "name": "st", "value": 2}]
    assert diff_stack("st", [1, 2], [1]) == [{"kind": "stack_pop", "name": "st", "value": 2}]
    assert diff_queue("q", [1, 2], [2, 3]) == [
        {"kind": "queue_pop", "name": "q", "value": 1},
        {"kind": "queue_push", "name": "q", "value": 3},
    ]


def test_path_events():
    assert path_events([1], [1, 2])[0] == [{"kind": "path_push", "value": 2}]
    ev, action, idx = path_events([1, 2], [1])
    assert ev == [{"kind": "path_pop", "value": 2}] and action == "pop" and idx == 1
    ev, action, idx = path_events([1, 2], [1, 5])
    assert ev == [{"kind": "path_replace", "index": 1, "old": 2, "new": 5}] and action == "replace"


def test_normalize_rejects_wrong_shape_at_runtime():
    h = StructureHint(type=StructureType.DP_2D, hint_variable="dp")
    st = normalize(h, {"found": True, "value": [1, 2, 3], "ctype": "std::vector<int>"})
    assert st["in_scope"] and st["value"] is None and "2-D" in st["error"]
    assert normalize(h, {"found": False}) == {"type": "dp_2d", "name": "dp", "in_scope": False, "value": None}


def test_t1_shape_array_writes_and_self_contained_steps():
    h = StructureHint(type=StructureType.ARRAY_1D, hint_variable="arr")
    vals = [[2, 4, 6], [4, 4, 6], [4, 8, 6], [4, 8, 12]]
    raws = [raw(6, [frame(0, arr=v, i=k)], {"arr": {"found": True, "value": v}}) for k, v in enumerate(vals)]
    steps = build_steps(req([h]), raws)
    writes = [[e for e in s["events"] if e["kind"] == "structure_write"] for s in steps]
    assert writes[0] == []
    assert writes[1] == [{"kind": "structure_write", "name": "arr", "path": [0], "old": 2, "new": 4}]
    assert writes[3] == [{"kind": "structure_write", "name": "arr", "path": [2], "old": 6, "new": 12}]
    # every step carries the full state (renderable without replay)
    assert [s["structures"]["arr"]["value"] for s in steps] == vals
    # hinted structures do not double-report as var_write
    assert not any(e["kind"] == "var_write" and e["name"] == "arr" for s in steps for e in s["events"])


def test_dp_cache_hit_and_frames():
    h = StructureHint(type=StructureType.DP_2D, hint_variable="dp", mode="memo")
    dp0 = [[-1, -1], [-1, -1]]
    dp1 = [[5, -1], [-1, -1]]
    main = frame(0)
    raws = [
        raw(10, [main], {"dp": {"found": False}}),
        raw(3, [frame(1, "f", 3), main], {"dp": {"found": True, "value": dp0}}, reads=[{"name": "dp", "path": [0, 0]}]),
        raw(3, [frame(2, "f", 3), main], {"dp": {"found": True, "value": dp1}}, reads=[{"name": "dp", "path": [0, 0]}],
            popped=[{"id": 1, "fn": "f", "return_value": 5}]),
    ]
    from app.schema import ViewHint, ViewType

    steps = build_steps(req([h], [ViewHint(type=ViewType.CALL_STACK)]), raws)
    kinds = [[e["kind"] for e in s["events"]] for s in steps]
    assert "frame_push" in kinds[1]
    reads = [e for e in steps[1]["events"] if e["kind"] == "structure_read"]
    assert reads == [{"kind": "structure_read", "name": "dp", "path": [0, 0], "hit": False}]
    ev2 = steps[2]["events"]
    assert {"kind": "frame_pop", "frame_id": 1, "return_value": 5} in ev2
    assert {"kind": "return_value", "value": 5} in ev2
    assert {"kind": "structure_write", "name": "dp", "path": [0, 0], "old": -1, "new": 5} in ev2
    assert {"kind": "structure_read", "name": "dp", "path": [0, 0], "hit": True} in ev2
    assert steps[2]["views"]["call_stack"]["depth"] == 2
    assert [f["frame_id"] for f in steps[2]["views"]["call_stack"]["frames"]] == [0, 2]


def test_backtrack_path_reports_scope_and_never_fakes_pops():
    from app.schema import ViewHint, ViewType

    r = req(views=[ViewHint(type=ViewType.BACKTRACK_PATH, hint_variable="path")])
    raws = [
        raw(1, [frame(0)], paths={"path": None}),  # not declared yet
        raw(2, [frame(0)], paths={"path": []}),
        raw(3, [frame(0)], paths={"path": [1]}),
        raw(4, [frame(0)], paths={"path": None}),  # left scope: no pop events
        raw(5, [frame(0)], paths={"path": [7]}),  # back in scope: no push events
        raw(6, [frame(0)], paths={"path": [9]}),
    ]
    steps = build_steps(r, raws)
    bt = [s["views"]["backtrack_path"] for s in steps]
    assert [b["in_scope"] for b in bt] == [False, True, True, False, True, True]
    path_events_per_step = [[e["kind"] for e in s["events"] if e["kind"].startswith("path_")] for s in steps]
    assert path_events_per_step == [[], [], ["path_push"], [], [], ["path_replace"]]
    assert bt[5]["last_action"] == "replace" and bt[5]["changed_index"] == 0


def test_collapse_drops_identical_fragments():
    raws = [raw(6, [frame(0, i=0)]), raw(6, [frame(0, i=0)]), raw(6, [frame(0, i=1)])]
    assert len(build_steps(req(), raws)) == 2
