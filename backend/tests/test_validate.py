from app.schema import StructureHint, StructureType, ViewHint, ViewType
from app.validate import classify, find_declarations, strip_code, validate

PROGRAM = """#include <bits/stdc++.h>
using namespace std;
int f(int day, int last, vector<vector<int>>& mat, vector<vector<int>>& dp) {
    return dp[day][last];
}
int main() {
    int n = 3; // dp is not declared here
    vector<int> arr = {1, 2};
    int grid[3][4];
    unordered_map<int, int> seen;
    map<string, int> freq;
    stack<int> st;
    queue<int> q;
    string s = "dp";
    vector<int> path;
    return 0;
}
"""


def hint(t, name, **kw):
    return StructureHint(type=t, hint_variable=name, **kw)


def test_t6_dp2d_on_1d_vector_is_rejected():
    src = "int main() {\n    vector<int> dp(6, 0);\n    return dp[5];\n}\n"
    r = validate(src, [hint(StructureType.DP_2D, "dp")], [])
    assert not r.ok
    assert r.errors[0].line == 2
    assert "dp_2d expects a 2-D container" in r.errors[0].message
    assert "vector<int>" in r.errors[0].message


def test_param_declarations_are_found():
    decls = find_declarations(strip_code(PROGRAM), "dp")
    assert [d.type_text for d in decls] == ["vector<vector<int>>"]
    assert classify(decls[0].type_text, decls[0].dims) == "rank2"


def test_c_arrays_and_containers_classify():
    code = strip_code(PROGRAM)
    kinds = {n: find_declarations(code, n)[0].kind for n in ("arr", "grid", "seen", "freq", "st", "q", "s")}
    assert kinds == {"arr": "rank1", "grid": "rank2", "seen": "umap", "freq": "omap",
                     "st": "stack", "q": "queue", "s": "string"}


def test_accepts_matching_hints():
    r = validate(PROGRAM, [
        hint(StructureType.DP_2D, "dp", mode="memo"),
        hint(StructureType.ARRAY_2D, "grid"),
        hint(StructureType.ARRAY_1D, "arr"),
        hint(StructureType.HASH_MAP, "seen"),
        hint(StructureType.HASH_MAP, "freq", ordered=True),
        hint(StructureType.STACK, "st"),
        hint(StructureType.QUEUE, "q"),
        hint(StructureType.STRING, "s"),
    ], [ViewHint(type=ViewType.CALL_STACK), ViewHint(type=ViewType.BACKTRACK_PATH, hint_variable="path")])
    assert r.ok, r.errors


def test_missing_main():
    r = validate("int f() { return 1; }", [], [])
    assert not r.ok and "main()" in r.errors[0].message


def test_unknown_variable():
    r = validate(PROGRAM, [hint(StructureType.ARRAY_1D, "nope")], [])
    assert not r.ok and "does not appear" in r.errors[0].message


def test_comment_mentions_do_not_count():
    src = "int main() {\n    // dp lives here\n    return 0;\n}\n"
    r = validate(src, [hint(StructureType.DP_1D, "dp")], [])
    assert not r.ok


def test_ordered_flag_mismatch():
    r = validate(PROGRAM, [hint(StructureType.HASH_MAP, "seen", ordered=True)], [])
    assert not r.ok and "unordered" in r.errors[0].message


def test_v3_types_still_rejected():
    r = validate(PROGRAM, [hint(StructureType.SEGMENT_TREE, "arr")], [])
    assert not r.ok and "not supported yet" in r.errors[0].message


def test_v2_type_mismatch_is_explained():
    r = validate(PROGRAM, [hint(StructureType.GRAPH, "arr")], [])  # arr is vector<int>
    assert not r.ok and "graph expects an adjacency list" in r.errors[0].message


V2_PROGRAM = """#include <bits/stdc++.h>
using namespace std;
struct ListNode { int val; ListNode* next; };
struct TreeNode { int val; TreeNode *left, *right; };
int fib(int n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }
int helper(int x) { return x + 1; }
int main() {
    ListNode* head = nullptr;
    TreeNode* root = nullptr;
    list<int> lst;
    vector<vector<int>> adj(3);
    vector<int> g[4];
    map<int, vector<int>> mg;
    priority_queue<int> pq;
    vector<int> hv;
    return fib(3) + helper(1);
}
"""


def test_v2_types_accept_their_declarations():
    r = validate(V2_PROGRAM, [
        hint(StructureType.LINKED_LIST, "head"),
        hint(StructureType.LINKED_LIST, "lst"),
        hint(StructureType.TREE_BINARY, "root"),
        hint(StructureType.GRAPH, "adj"),
        hint(StructureType.GRAPH, "g"),
        hint(StructureType.GRAPH, "mg"),
        hint(StructureType.HEAP, "pq"),
        hint(StructureType.HEAP, "hv"),
        hint(StructureType.RECURSION_TREE, "fib"),
    ], [])
    assert r.ok, r.errors
    assert any("used as a heap" in w.message for w in r.warnings)


def test_v2_rejections():
    bad = [
        (StructureType.TREE_BINARY, "adj", "tree_binary expects a pointer to a tree node"),
        (StructureType.LINKED_LIST, "pq", "linked_list expects a pointer to a list node"),
        (StructureType.RECURSION_TREE, "head", "expects the name of a function"),
    ]
    for t, name, msg in bad:
        r = validate(V2_PROGRAM, [hint(t, name)], [])
        assert not r.ok and msg in r.errors[0].message, (t, r.errors)
    w = validate(V2_PROGRAM, [hint(StructureType.RECURSION_TREE, "helper")], [])
    assert w.ok and "does not seem to call itself" in w.warnings[0].message


def test_v2_suggestions():
    s = validate(V2_PROGRAM, [], []).suggestions
    assert s["linked_list"] == "head" and s["tree_binary"] == "root"
    assert s["graph"] == "adj" and s["heap"] == "pq" and s["recursion_tree"] == "fib"


def test_backtrack_path_needs_variable():
    r = validate(PROGRAM, [], [ViewHint(type=ViewType.BACKTRACK_PATH)])
    assert not r.ok


def test_suggestions_are_heuristic_only():
    r = validate(PROGRAM, [], [])
    assert r.ok
    assert r.suggestions.get("dp_2d") == "dp"
    assert r.suggestions.get("stack") == "st"
    assert r.suggestions.get("queue") == "q"
    assert r.suggestions.get("array_1d") == "arr"
