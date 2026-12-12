"""v2 structure shaping (no gdb needed): graph formats, lists, trees, heaps, recursion trees."""
from app.postprocess import RecursionTreeBuilder, graph_value, linked_list_value, normalize, tree_value
from app.schema import StructureHint, StructureType


def hint(t, name="x", **kw):
    return StructureHint(type=t, hint_variable=name, **kw)


# ---------------------------------------------------------------------------
# graph
# ---------------------------------------------------------------------------
def test_undirected_adjacency_list_draws_each_edge_once():
    g = graph_value([[1, 2], [0], [0]])
    assert g["format"] == "list" and g["nodes"] == [0, 1, 2]
    assert not g["directed"]
    assert sorted((e["u"], e["v"]) for e in g["edges"]) == [(0, 1), (0, 2)]


def test_directed_list_keeps_every_arc():
    g = graph_value([[1], [2], []])
    assert g["directed"] and [(e["u"], e["v"]) for e in g["edges"]] == [(0, 1), (1, 2)]


def test_weighted_pairs_and_dict_pairs():
    g = graph_value([[[1, 5]], [[0, 5]]])
    assert g["edges"] == [{"u": 0, "v": 1, "w": 5}] and not g["directed"]
    g2 = graph_value([[{"first": 1, "second": 9}], []])
    assert g2["edges"] == [{"u": 0, "v": 1, "w": 9}] and g2["directed"]


def test_weighted_list_with_two_pairs_per_row_is_not_mistaken_for_a_map():
    rows = [[[1, 4], [2, 1]], [[0, 4], [2, 2]], [[0, 1], [1, 2]]]
    g = graph_value(rows, "std::vector<std::vector<std::pair<int, int> > >")
    assert g["format"] == "list" and len(g["edges"]) == 3


def test_matrix_and_map():
    m = graph_value([[0, 1, 0], [1, 0, 1], [0, 1, 0]])
    assert m["format"] == "matrix" and sorted((e["u"], e["v"]) for e in m["edges"]) == [(0, 1), (1, 2)]
    mp = graph_value([["a", ["b"]], ["b", ["a", "c"]]], "std::map<std::string, std::vector<std::string> >")
    assert mp["format"] == "map" and mp["nodes"] == ["a", "b", "c"]


def test_graph_neighbour_beyond_row_count_adds_nodes():
    g = graph_value([[3], []])
    assert g["nodes"] == [0, 1, 2, 3]


def test_graph_rejects_non_graphs():
    assert graph_value(5) is None
    assert graph_value([1, 2, 3]) is None
    assert normalize(hint(StructureType.GRAPH), {"found": True, "value": 7, "ctype": "int"})["error"]


# ---------------------------------------------------------------------------
# linked list / tree
# ---------------------------------------------------------------------------
def snap(nodes, anchor="0x1", pointers=None, links=("next",)):
    return {"linked": {"nodes": nodes, "anchor": anchor, "pointers": pointers or {}, "frame_fn": "main",
                       "link_fields": list(links), "truncated": False, "unreadable": False}}


def test_linked_list_shape_and_cycle():
    raw = snap([
        {"id": "0x1", "val": 1, "links": {"next": "0x2"}},
        {"id": "0x2", "val": 2, "links": {"next": None}},
    ], pointers={"curr": "0x2"})
    v = linked_list_value(raw, hint(StructureType.LINKED_LIST))
    assert [(n["val"], n["next"]) for n in v["nodes"]] == [(1, "0x2"), (2, None)]
    assert v["pointers"] == {"curr": "0x2"} and not v["cycle"] and not v["doubly"]
    cyc = snap([
        {"id": "0x1", "val": 1, "links": {"next": "0x2"}},
        {"id": "0x2", "val": 2, "links": {"next": "0x1"}},
    ])
    assert linked_list_value(cyc, hint(StructureType.LINKED_LIST))["cycle"]


def test_doubly_linked_and_std_list():
    raw = snap([{"id": "0x1", "val": 1, "links": {"next": None, "prev": None}}], links=("next", "prev"))
    assert linked_list_value(raw, hint(StructureType.LINKED_LIST))["doubly"]
    std = linked_list_value({"found": True, "value": [5, 6]}, hint(StructureType.LINKED_LIST))
    assert [(n["id"], n["val"], n["next"]) for n in std["nodes"]] == [("n0", 5, "n1"), ("n1", 6, None)]


def test_tree_shape_needs_two_links():
    raw = snap([{"id": "0x1", "val": 4, "links": {"left": "0x2", "right": None}},
                {"id": "0x2", "val": 2, "links": {"left": None, "right": None}}], links=("left", "right"))
    t = tree_value(raw)
    assert t["nodes"][0] == {"id": "0x1", "val": 4, "left": "0x2", "right": None}
    assert tree_value(snap([], links=("next",))) is None


def test_heap_order_from_comparator():
    mx = normalize(hint(StructureType.HEAP), {"found": True, "value": [9, 5], "ctype": "std::priority_queue<int, std::vector<int>, std::less<int> >"})
    mn = normalize(hint(StructureType.HEAP), {"found": True, "value": [1, 5], "ctype": "std::priority_queue<int, std::vector<int>, std::greater<int> >"})
    assert mx["value"] == {"items": [9, 5], "order": "max"} and mn["value"]["order"] == "min"


# ---------------------------------------------------------------------------
# recursion tree
# ---------------------------------------------------------------------------
def frame(fid, fn, **args):
    return {"id": fid, "fn": fn, "line": 1, "args": args, "locals": {}}


def test_recursion_tree_parents_states_and_returns():
    b = RecursionTreeBuilder("fib")
    main = frame(0, "main")
    s1 = b.step({"frames": [frame(1, "fib", n=2), main], "popped": []})
    assert [(x["id"], x["parent"], x["state"]) for x in s1["nodes"]] == [(1, None, "running")]
    s2 = b.step({"frames": [frame(2, "fib", n=1), frame(1, "fib", n=2), main], "popped": []})
    assert [(x["id"], x["parent"], x["state"]) for x in s2["nodes"]] == [(1, None, "waiting"), (2, 1, "running")]
    s3 = b.step({"frames": [frame(3, "fib", n=0), frame(1, "fib", n=2), main], "popped": [{"id": 2, "return_value": 1}]})
    done = {x["id"]: x for x in s3["nodes"]}
    assert done[2]["state"] == "done" and done[2]["ret"] == 1
    assert done[3]["parent"] == 1 and done[3]["args"] == {"n": 0}
    # earlier snapshots are not mutated by later steps (steps stay self-contained)
    assert s1["nodes"][0]["state"] == "running"


def test_recursion_tree_ignores_other_functions_and_member_names():
    b = RecursionTreeBuilder("dfs")
    s = b.step({"frames": [frame(2, "helper"), frame(1, "Solution::dfs", i=0), frame(0, "main")], "popped": []})
    assert [(x["id"], x["state"]) for x in s["nodes"]] == [(1, "waiting")]  # running is helper
