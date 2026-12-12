"""Static checks that run BEFORE any execution.

Rules (spec §3):
  * main() must exist (v1 requires a full program)
  * every hint_variable must appear in the source
  * the hinted StructureType must match the variable's declared type —
    a dp_2d hint on a 1-D vector is rejected, never mis-rendered
Plus the v1 name heuristic: suggestions only, never applied automatically.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Optional

from .schema import (
    SUPPORTED_STRUCTURE_TYPES,
    StructureHint,
    StructureType,
    ValidateIssue,
    ValidateResponse,
    ViewHint,
    ViewType,
)

KEYWORDS = {
    "return", "else", "case", "new", "delete", "throw", "sizeof", "goto", "using",
    "typedef", "namespace", "if", "while", "for", "switch", "do", "co_return", "co_yield",
}
_IDENT = re.compile(r"^[A-Za-z_]\w*$")


@dataclass
class Decl:
    line: int
    type_text: str  # e.g. "vector<vector<int>>", "int", "auto"
    dims: int  # trailing C-array dimensions: int a[3][4] -> 2
    ptr: bool = False  # declared as a pointer: `ListNode* head`

    @property
    def kind(self) -> str:
        return classify(self.type_text, self.dims, self.ptr)

    def pretty(self) -> str:
        return self.type_text + ("*" if self.ptr else "") + "".join("[]" for _ in range(self.dims))


def strip_code(source: str) -> list[str]:
    """Remove comments and string/char literal contents, keep line numbering."""
    out, i, n = [], 0, len(source)
    buf = []
    in_block = False
    while i < n:
        c = source[i]
        if in_block:
            if source.startswith("*/", i):
                in_block = False
                i += 2
                continue
            buf.append("\n" if c == "\n" else " ")
            i += 1
            continue
        if source.startswith("/*", i):
            in_block = True
            i += 2
            continue
        if source.startswith("//", i):
            while i < n and source[i] != "\n":
                i += 1
            continue
        if c in "\"'":
            q = c
            buf.append(q)
            i += 1
            while i < n and source[i] != q and source[i] != "\n":
                i += 2 if source[i] == "\\" else 1
            buf.append(q)
            i += 1
            continue
        buf.append(c)
        i += 1
    out = "".join(buf).split("\n")
    return out


def _type_before(prefix: str) -> Optional[str]:
    """Given text before a name, return the declared type if it looks like a declaration."""
    s = prefix.rstrip()
    while s and s[-1] in "&*":
        s = s[:-1].rstrip()
    if s.endswith("const"):
        s = s[: -len("const")].rstrip()
    if not s:
        return None
    if s.endswith(">"):
        depth, j = 0, len(s) - 1
        while j >= 0:
            if s[j] == ">":
                depth += 1
            elif s[j] == "<":
                depth -= 1
                if depth == 0:
                    break
            j -= 1
        if j < 0:
            return None
        m = re.search(r"((?:[A-Za-z_]\w*::)*[A-Za-z_]\w*)\s*$", s[:j])
        if not m:
            return None
        return (m.group(1) + s[j:]).replace(" ", "")
    m = re.search(r"((?:[A-Za-z_]\w*::)*[A-Za-z_]\w*)$", s)
    if not m:
        return None
    word = m.group(1)
    if word in KEYWORDS:
        return None
    before = s[: m.start()].rstrip()
    # "long long", "unsigned int" etc.
    m2 = re.search(r"(unsigned|signed|long|short)$", before)
    if m2:
        word = m2.group(1) + " " + word
    return word


def find_declarations(code_lines: list[str], name: str) -> list[Decl]:
    decls = []
    pat = re.compile(r"\b%s\b" % re.escape(name))
    for ln, text in enumerate(code_lines, start=1):
        for m in pat.finditer(text):
            before = text[: m.start()]
            if before.rstrip().endswith((".", "->", "::")):
                continue
            t = _type_before(before)
            if t is None:
                continue
            after = text[m.end():]
            if re.match(r"\s*\(", after) and not re.match(r"\s*\(\s*[\w\-\d]", after):
                continue  # looks like a function declaration `T name()`
            dims = 0
            rest = after
            while True:
                mm = re.match(r"\s*\[[^\]]*\]", rest)
                if not mm:
                    break
                dims += 1
                rest = rest[mm.end():]
            decls.append(Decl(ln, t, dims, ptr=before.rstrip().rstrip("&").rstrip().endswith("*")))
    return decls


def _norm(t: str) -> str:
    t = t.replace("std::", "").replace(" ", "")
    return re.sub(r"^(const|static|constexpr|inline)", "", t)


def classify(type_text: str, dims: int, ptr: bool = False) -> str:
    t = _norm(type_text)
    base_char = t in ("char", "unsignedchar", "signedchar")
    if ptr and dims == 0:
        return "ptr"  # e.g. ListNode* head, TreeNode* root
    if dims >= 2:
        return "rank2"
    if dims == 1:
        if t.startswith(("vector<", "list<", "set<", "unordered_set<")):
            return "adjarr"  # vector<int> adj[N]: an array of neighbour lists
        return "chararray" if base_char else "rank1"
    if t == "auto":
        return "unknown"
    if t in ("string", "__cxx11::string", "basic_string<char>"):
        return "string"
    if re.match(r"(vector|array|deque)<(vector|array|deque)<", t) or t.startswith("vector<string"):
        return "rank2"
    if t.startswith("stack<"):
        return "stack"
    if t.startswith("queue<"):
        return "queue"
    if t.startswith("deque<"):
        return "deque"
    if t.startswith("priority_queue<"):
        return "heap"
    if t.startswith(("unordered_map<", "unordered_multimap<")):
        return "umap"
    if t.startswith(("map<", "multimap<")):
        return "omap"
    if t.startswith(("unordered_set<", "unordered_multiset<")):
        return "uset"
    if t.startswith(("set<", "multiset<")):
        return "oset"
    if t.startswith(("list<", "forward_list<")):
        return "stdlist"
    if t.startswith(("vector<", "array<")):
        return "rank1"
    if t in ("int", "long", "longlong", "unsigned", "unsignedint", "short", "char", "bool",
             "double", "float", "size_t", "int64_t", "uint64_t", "int32_t"):
        return "scalar"
    return "unknown"


ACCEPT: dict[StructureType, set[str]] = {
    StructureType.ARRAY_1D: {"rank1", "chararray", "deque", "string"},
    StructureType.DP_1D: {"rank1", "deque"},
    StructureType.ARRAY_2D: {"rank2"},
    StructureType.DP_2D: {"rank2"},
    StructureType.STRING: {"string", "chararray"},
    StructureType.STACK: {"stack", "rank1", "deque"},
    StructureType.QUEUE: {"queue", "deque"},
    StructureType.HASH_MAP: {"umap", "omap"},
    StructureType.HASH_SET: {"uset", "oset"},
    # v2
    StructureType.LINKED_LIST: {"ptr", "stdlist"},
    StructureType.TREE_BINARY: {"ptr"},
    StructureType.GRAPH: {"rank2", "adjarr", "umap", "omap"},
    StructureType.HEAP: {"heap", "rank1"},
}
ACCEPT[StructureType.ARRAY_2D] = ACCEPT[StructureType.ARRAY_2D] | {"adjarr"}

EXPECTED_TEXT = {
    StructureType.ARRAY_1D: "a 1-D container (vector<T>, array<T,N> or T[N])",
    StructureType.DP_1D: "a 1-D container (vector<T> or T[N])",
    StructureType.ARRAY_2D: "a 2-D container (vector<vector<T>> or T[N][M])",
    StructureType.DP_2D: "a 2-D container (vector<vector<T>> or T[N][M])",
    StructureType.STRING: "a std::string or char[]",
    StructureType.STACK: "a std::stack<T> (or a vector/deque used as a stack)",
    StructureType.QUEUE: "a std::queue<T> or std::deque<T>",
    StructureType.HASH_MAP: "an unordered_map<K,V> or map<K,V>",
    StructureType.HASH_SET: "an unordered_set<T> or set<T>",
    StructureType.LINKED_LIST: "a pointer to a list node (ListNode* head) or a std::list",
    StructureType.TREE_BINARY: "a pointer to a tree node (TreeNode* root)",
    StructureType.GRAPH: "an adjacency list (vector<vector<int>>, vector<int> adj[N], map<int, vector<int>>) or a 0/1 adjacency matrix",
    StructureType.HEAP: "a priority_queue<T> (or a vector used with make_heap)",
}

KIND_TEXT = {
    "rank1": "1-D", "rank2": "2-D", "chararray": "char array", "string": "string",
    "stack": "stack", "queue": "queue", "deque": "deque", "heap": "priority_queue",
    "umap": "unordered_map", "omap": "map", "uset": "unordered_set", "oset": "set",
    "scalar": "scalar", "ptr": "pointer", "stdlist": "std::list", "adjarr": "array of lists",
}

HEURISTICS: list[tuple[re.Pattern, list[StructureType]]] = [
    (re.compile(r"^(dp|memo|dp\d|f)$"), [StructureType.DP_2D, StructureType.DP_1D]),
    (re.compile(r"^(mat|matrix|grid|board|g)$"), [StructureType.ARRAY_2D]),
    (re.compile(r"^(arr|nums|a|v|vec)$"), [StructureType.ARRAY_1D]),
    (re.compile(r"^(st|stk|stack|s)$"), [StructureType.STACK]),
    (re.compile(r"^(q|queue|dq)$"), [StructureType.QUEUE]),
    (re.compile(r"^(seen|vis|visited|used)$"), [StructureType.HASH_SET, StructureType.ARRAY_1D]),
    (re.compile(r"^(mp|m|freq|cnt|count|idx|pos)$"), [StructureType.HASH_MAP]),
    (re.compile(r"^(s|str|word|t)$"), [StructureType.STRING]),
    (re.compile(r"^(head|list|l1|l2|lst)$"), [StructureType.LINKED_LIST]),
    (re.compile(r"^(root|tree|bst)$"), [StructureType.TREE_BINARY]),
    (re.compile(r"^(adj|graph|edges|al)$"), [StructureType.GRAPH]),
    (re.compile(r"^(pq|heap|minheap|maxheap|minHeap|maxHeap)$"), [StructureType.HEAP]),
]


def _all_decl_names(code_lines: list[str]) -> dict[str, list[Decl]]:
    names: dict[str, list[Decl]] = {}
    for text in code_lines:
        for m in re.finditer(r"\b([A-Za-z_]\w*)\b", text):
            names.setdefault(m.group(1), [])
    out = {}
    for n in names:
        if n in KEYWORDS:
            continue
        d = find_declarations(code_lines, n)
        if d:
            out[n] = d
    return out


def suggest(code_lines: list[str]) -> dict[str, str]:
    decls = _all_decl_names(code_lines)
    out: dict[str, str] = {}
    for pat, types in HEURISTICS:
        for name, ds in decls.items():
            if not pat.match(name):
                continue
            kinds = {d.kind for d in ds}
            for t in types:
                if t.value in out:
                    continue
                if kinds & ACCEPT[t]:
                    out[t.value] = name
    rec = recursive_functions(code_lines)
    if rec:
        out[StructureType.RECURSION_TREE.value] = rec[0]
    return out


_FN_DEF = re.compile(r"\b([A-Za-z_]\w*)\s*\(([^;{}]*)\)\s*(?:const\s*)?\{")
_NOT_FUNCTIONS = KEYWORDS | {"main", "if", "for", "while", "switch", "catch", "sizeof"}


def recursive_functions(code_lines: list[str]) -> list[str]:
    """Functions whose own body calls them again (in definition order)."""
    joined = "\n".join(code_lines)
    out = []
    for m in _FN_DEF.finditer(joined):
        name = m.group(1)
        if name in _NOT_FUNCTIONS or name in out:
            continue
        # body = from the opening brace to its matching close
        i, depth = m.end() - 1, 0
        for j in range(i, len(joined)):
            if joined[j] == "{":
                depth += 1
            elif joined[j] == "}":
                depth -= 1
                if depth == 0:
                    if re.search(r"\b%s\s*\(" % re.escape(name), joined[i:j]):
                        out.append(name)
                    break
    return out


def validate(source: str, structures: list[StructureHint], views: list[ViewHint]) -> ValidateResponse:
    errors: list[ValidateIssue] = []
    warnings: list[ValidateIssue] = []
    code = strip_code(source)
    joined = "\n".join(code)

    if not re.search(r"\bint\s+main\s*\(", joined):
        errors.append(ValidateIssue(line=None, message="main() not found. v1 traces a full program: add int main()."))

    seen_names: set[str] = set()
    for h in structures:
        name = h.hint_variable.strip()
        if h.type not in SUPPORTED_STRUCTURE_TYPES:
            errors.append(ValidateIssue(line=None, message=f"{h.type.value} is not supported yet."))
            continue
        if not name:
            errors.append(ValidateIssue(line=None, message=f"{h.type.value}: hint variable is empty."))
            continue
        if not _IDENT.match(name):
            errors.append(ValidateIssue(line=None, message=f"`{name}` is not a valid C++ identifier."))
            continue
        if name in seen_names:
            errors.append(ValidateIssue(line=None, message=f"`{name}` is selected twice; each variable can have one structure type."))
            continue
        seen_names.add(name)
        if h.type == StructureType.RECURSION_TREE:
            # the hint names a recursive FUNCTION, not a variable
            if not re.search(r"\b%s\s*\([^;{}]*\)\s*(?:const\s*)?\{" % re.escape(name), joined):
                errors.append(ValidateIssue(line=None, message=(
                    f"recursion_tree expects the name of a function defined in this program; "
                    f"no function `{name}(...) {{ … }}` was found.")))
            elif name not in recursive_functions(code):
                warnings.append(ValidateIssue(line=None, message=f"`{name}` does not seem to call itself; the tree will have one level."))
            continue
        if not re.search(r"\b%s\b" % re.escape(name), joined):
            errors.append(ValidateIssue(line=None, message=f"Variable `{name}` ({h.type.value}) does not appear in the source."))
            continue
        decls = find_declarations(code, name)
        known = [d for d in decls if d.kind != "unknown"]
        if not known:
            warnings.append(ValidateIssue(
                line=decls[0].line if decls else None,
                message=f"Could not determine the declared type of `{name}`; it will be checked at runtime."))
            continue
        bad = [d for d in known if d.kind not in ACCEPT[h.type]]
        good = [d for d in known if d.kind in ACCEPT[h.type]]
        if bad and not good:
            d = bad[0]
            errors.append(ValidateIssue(line=d.line, message=(
                f"{h.type.value} expects {EXPECTED_TEXT[h.type]}, but `{name}` is declared as "
                f"{d.pretty()} ({KIND_TEXT.get(d.kind, d.kind)}) on line {d.line}.")))
            continue
        if bad:
            d = bad[0]
            warnings.append(ValidateIssue(line=d.line, message=(
                f"`{name}` is also declared as {d.pretty()} on line {d.line}; "
                f"only scopes where it is {EXPECTED_TEXT[h.type]} will render.")))
        kinds = {d.kind for d in good}
        if h.type in (StructureType.HASH_MAP, StructureType.HASH_SET):
            ordered_kinds = {"omap", "oset"}
            is_ordered = bool(kinds & ordered_kinds)
            if h.ordered is True and not is_ordered:
                errors.append(ValidateIssue(line=good[0].line, message=(
                    f"`{name}` is unordered ({good[0].pretty()}) but the `ordered` flag is set.")))
            elif h.ordered is False and is_ordered:
                errors.append(ValidateIssue(line=good[0].line, message=(
                    f"`{name}` is a sorted std::{'map' if h.type == StructureType.HASH_MAP else 'set'} "
                    "but the `ordered` flag is off.")))
        if h.type == StructureType.HEAP and kinds <= {"rank1"}:
            warnings.append(ValidateIssue(line=good[0].line, message=(
                f"`{name}` is a {good[0].pretty()} used as a heap (make_heap/push_heap); index 0 is shown as the top.")))
        if h.type == StructureType.STACK and kinds <= {"rank1", "deque"}:
            warnings.append(ValidateIssue(line=good[0].line, message=(
                f"`{name}` is a {good[0].pretty()} used as a stack; the last element is shown as top.")))

    for v in views:
        if v.type == ViewType.BACKTRACK_PATH:
            name = (v.hint_variable or "").strip()
            if not name:
                errors.append(ValidateIssue(line=None, message="Backtracking path needs a hint variable (e.g. `path`)."))
            elif not re.search(r"\b%s\b" % re.escape(name), joined):
                errors.append(ValidateIssue(line=None, message=f"Backtracking path variable `{name}` does not appear in the source."))
            else:
                known = [d for d in find_declarations(code, name) if d.kind != "unknown"]
                if known and not any(d.kind in ("rank1", "deque", "string") for d in known):
                    d = known[0]
                    errors.append(ValidateIssue(line=d.line, message=(
                        f"Backtracking path expects a 1-D vector/string, but `{name}` is declared as {d.pretty()} on line {d.line}.")))

    return ValidateResponse(ok=not errors, errors=errors, warnings=warnings, suggestions=suggest(code))
