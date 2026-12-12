"""Raw tracer snapshots → contract-shaped TraceResponse (see packages/types).

The tracer (sandbox/tracer/trace.py) only records state. Everything the UI
animates — TraceEvents — is derived here by diffing consecutive steps, so the
event semantics live in one testable place.

Timing convention (also documented on TraceStep):
  * step k is paused BEFORE `line` runs
  * write / push / pop / insert / erase / frame events in step k describe the
    change caused since step k-1 (i.e. by the previous line)
  * structure_read / map_lookup in step k describe what `line` is about to read
"""
from __future__ import annotations

import json
from typing import Any, Optional

from .schema import StructureHint, StructureType, TraceRequest, ViewType

MAX_EVENTS_PER_STRUCTURE = 256
DP_UNSET = (-1, None)
SIGNAL_TEXT = {
    "SIGSEGV": "segmentation fault (invalid memory access)",
    "SIGFPE": "arithmetic error (e.g. division by zero)",
    "SIGABRT": "aborted (failed assertion, uncaught exception or bad free)",
    "SIGBUS": "bus error",
    "SIGILL": "illegal instruction",
    "SIGKILL": "killed (resource limit)",
    "SIGXCPU": "CPU time limit exceeded",
}


def _nl(s: Optional[str]) -> Optional[str]:
    return None if s is None else s.replace("\r\n", "\n")


def _key(v: Any) -> str:
    return json.dumps(v, sort_keys=True, default=str)


# ---------------------------------------------------------------------------
# structure normalisation
# ---------------------------------------------------------------------------
def _is_scalar(v: Any) -> bool:
    return not isinstance(v, (list, dict))


def _chars_to_str(v: list) -> str:
    out = []
    for c in v:
        if c == "\\0":
            break
        out.append(c if isinstance(c, str) else str(c))
    return "".join(out)


def normalize(hint: StructureHint, raw: Optional[dict]) -> dict:
    t = hint.type
    state: dict[str, Any] = {"type": t.value, "name": hint.hint_variable, "in_scope": False, "value": None}
    flags = hint.flags()
    if flags:
        state["flags"] = flags
    if not raw or not raw.get("found"):
        return state
    state["in_scope"] = True
    v = raw.get("value")
    if raw.get("truncated"):
        state["truncated"] = True
    if raw.get("length") is not None:
        state["length"] = raw["length"]
    ctype = raw.get("ctype", "")

    def fail(msg: str) -> dict:
        state["value"] = None
        state["error"] = msg
        return state

    if t in (StructureType.ARRAY_1D, StructureType.DP_1D):
        if isinstance(v, str):
            v = list(v)
        if not isinstance(v, list):
            return fail(f"expected a 1-D container, found {ctype}")
        if any(isinstance(x, list) for x in v):
            return fail(f"expected a 1-D container, found a 2-D value ({ctype})")
    elif t in (StructureType.ARRAY_2D, StructureType.DP_2D):
        if not isinstance(v, list):
            return fail(f"expected a 2-D container, found {ctype}")
        v = [list(r) if isinstance(r, str) else r for r in v]
        if not all(isinstance(r, list) for r in v):
            return fail(f"expected a 2-D container, found a 1-D value ({ctype})")
    elif t == StructureType.STRING:
        if isinstance(v, list):
            v = _chars_to_str(v)
        if not isinstance(v, str):
            return fail(f"expected a string, found {ctype}")
    elif t in (StructureType.STACK, StructureType.QUEUE, StructureType.HASH_SET):
        if not isinstance(v, list):
            return fail(f"expected a container, found {ctype}")
    elif t == StructureType.HASH_MAP:
        if not isinstance(v, list) or not all(isinstance(p, list) and len(p) == 2 for p in v):
            return fail(f"expected a map, found {ctype}")
    state["value"] = v
    return state


# ---------------------------------------------------------------------------
# diffs
# ---------------------------------------------------------------------------
def diff_cells(name: str, old: Any, new: Any, path: list[int], out: list[dict]) -> None:
    if len(out) >= MAX_EVENTS_PER_STRUCTURE:
        return
    if isinstance(old, str) and isinstance(new, str) and not path:
        old, new = list(old), list(new)
    if isinstance(old, list) and isinstance(new, list):
        for i in range(max(len(old), len(new))):
            o = old[i] if i < len(old) else None
            n = new[i] if i < len(new) else None
            if o != n:
                diff_cells(name, o, n, path + [i], out)
        return
    if old != new:
        out.append({"kind": "structure_write", "name": name, "path": path, "old": old, "new": new})


def diff_stack(name: str, old: list, new: list) -> list[dict]:
    k = 0
    while k < min(len(old), len(new)) and old[k] == new[k]:
        k += 1
    ev = [{"kind": "stack_pop", "name": name, "value": v} for v in reversed(old[k:])]
    ev += [{"kind": "stack_push", "name": name, "value": v} for v in new[k:]]
    return ev


def diff_queue(name: str, old: list, new: list) -> list[dict]:
    for p in range(len(old) + 1):
        rest = old[p:]
        if new[: len(rest)] == rest:
            ev = [{"kind": "queue_pop", "name": name, "value": v} for v in old[:p]]
            ev += [{"kind": "queue_push", "name": name, "value": v} for v in new[len(rest):]]
            return ev
    return []


def diff_map(name: str, old: list, new: list, has_values: bool) -> list[dict]:
    if has_values:
        o = {_key(k): (k, v) for k, v in old}
        n = {_key(k): (k, v) for k, v in new}
    else:
        o = {_key(k): (k, None) for k in old}
        n = {_key(k): (k, None) for k in new}
    ev = []
    for kk, (k, v) in n.items():
        if kk not in o or o[kk][1] != v:
            e = {"kind": "map_insert", "name": name, "key": k}
            if has_values:
                e["value"] = v
            ev.append(e)
    for kk, (k, v) in o.items():
        if kk not in n:
            ev.append({"kind": "map_erase", "name": name, "key": k})
    return ev


def structure_events(hint: StructureHint, prev: Optional[dict], cur: dict) -> list[dict]:
    if not prev or not prev.get("in_scope") or not cur.get("in_scope"):
        return []
    if prev.get("value") is None or cur.get("value") is None:
        return []
    name, t = hint.hint_variable, hint.type
    old, new = prev["value"], cur["value"]
    if old == new:
        return []
    if t == StructureType.STACK:
        return diff_stack(name, old, new)
    if t == StructureType.QUEUE:
        return diff_queue(name, old, new)
    if t == StructureType.HASH_MAP:
        return diff_map(name, old, new, True)
    if t == StructureType.HASH_SET:
        return diff_map(name, old, new, False)
    out: list[dict] = []
    diff_cells(name, old, new, [], out)
    return out


def path_events(old: list, new: list) -> tuple[list[dict], str, Optional[int]]:
    if old == new:
        return [], "none", None
    if len(old) == len(new):
        idx = [i for i in range(len(old)) if old[i] != new[i]]
        return ([{"kind": "path_replace", "index": i, "old": old[i], "new": new[i]} for i in idx],
                "replace", idx[0])
    k = 0
    while k < min(len(old), len(new)) and old[k] == new[k]:
        k += 1
    ev = [{"kind": "path_pop", "value": v} for v in reversed(old[k:])]
    ev += [{"kind": "path_push", "value": v} for v in new[k:]]
    action = "push" if len(new) > len(old) else "pop"
    changed = len(new) - 1 if action == "push" else len(new)
    return ev, action, changed


def _cell(value: Any, path: list[int]) -> Any:
    cur = value
    for i in path:
        if isinstance(cur, (list, str)) and 0 <= i < len(cur):
            cur = cur[i]
        else:
            return None
    return cur


# ---------------------------------------------------------------------------
# main entry
# ---------------------------------------------------------------------------
def _frame(rec: dict) -> dict:
    return {
        "frame_id": rec["id"],
        "fn_name": rec["fn"],
        "args": rec.get("args", {}),
        "locals": rec.get("locals", {}),
        "line": rec["line"],
    }


def _visible_state(raw: dict) -> tuple:
    return (
        raw["line"],
        tuple(f["id"] for f in raw["frames"]),
        _key(raw["frames"][0].get("args")), _key(raw["frames"][0].get("locals")),
        _key(raw.get("structures")), _key(raw.get("paths")), _key(raw.get("watch")),
        raw.get("stdout"), raw.get("stderr"),
    )


def collapse(raw_steps: list[dict]) -> list[dict]:
    """Drop stops that change nothing visible.

    The tracer breaks on every DWARF statement fragment, so `a[i] *= 2` can
    stop twice before the write lands. A stop on the same line, in the same
    frames, with identical state and no frame pops adds nothing to replay.
    """
    out: list[dict] = []
    last = None
    for raw in raw_steps:
        sig = _visible_state(raw)
        if last is not None and sig == last and not raw.get("popped") and not raw.get("signal"):
            continue
        out.append(raw)
        last = sig
    return out


def build_steps(req: TraceRequest, raw_steps: list[dict]) -> list[dict]:
    raw_steps = collapse(raw_steps)
    hints = {h.hint_variable: h for h in req.structures}
    cs_view = next((v for v in req.views if v.type == ViewType.CALL_STACK), None)
    bt_view = next((v for v in req.views if v.type == ViewType.BACKTRACK_PATH), None)
    max_depth = (cs_view.max_depth if cs_view and cs_view.max_depth else 20)
    include = set(cs_view.include) if cs_view and cs_view.include else None

    steps: list[dict] = []
    prev_structs: dict[str, dict] = {}
    prev_ids: set[int] = set()
    known_vars: dict[int, dict] = {}  # frame_id -> last seen args+locals (captured frames only)
    prev_watch: dict[str, Any] = {}
    prev_path: Optional[list] = None

    for i, raw in enumerate(raw_steps):
        frames = raw["frames"]  # innermost first
        active = frames[0]
        events: list[dict] = []

        # --- frames ----------------------------------------------------------
        for p in raw.get("popped", []):
            events.append({"kind": "frame_pop", "frame_id": p["id"], "return_value": p.get("return_value")})
            if p.get("return_value") is not None:
                events.append({"kind": "return_value", "value": p["return_value"]})
            known_vars.pop(p["id"], None)
        cur_ids = {f["id"] for f in frames}
        for f in reversed(frames):
            if f["id"] not in prev_ids and i > 0:
                events.append({"kind": "frame_push", "frame": _frame(f)})

        # --- variables -------------------------------------------------------
        active_vars = {**active.get("args", {}), **active.get("locals", {})}
        before = known_vars.get(active["id"])
        if before is not None:
            for k, v in active_vars.items():
                if k in hints:
                    continue  # hinted structures get structure_* events instead
                if k not in before or before[k] != v:
                    events.append({"kind": "var_write", "name": k, "old": before.get(k), "new": v})
        watch = raw.get("watch", {})
        for k, v in watch.items():
            if k in active_vars:
                continue
            if k in prev_watch and prev_watch[k] != v:
                events.append({"kind": "var_write", "name": k, "old": prev_watch[k], "new": v})
        if cs_view:
            for f in frames[1:]:
                if "locals" not in f:
                    continue
                vars_ = {**f.get("args", {}), **f.get("locals", {})}
                b = known_vars.get(f["id"])
                if b is not None and b != vars_:
                    events.append({"kind": "frame_update", "frame_id": f["id"], "locals": vars_})
        for f in frames:
            if "locals" in f:
                known_vars[f["id"]] = {**f.get("args", {}), **f.get("locals", {})}
        prev_watch = watch

        locals_out = dict(active_vars)
        for k, v in watch.items():
            locals_out.setdefault(k, v)

        # --- structures ------------------------------------------------------
        structs_out: dict[str, dict] = {}
        for name, hint in hints.items():
            st = normalize(hint, raw.get("structures", {}).get(name))
            structs_out[name] = st
            events.extend(structure_events(hint, prev_structs.get(name), st))
        for r in raw.get("reads", []):
            hint = hints.get(r["name"])
            st = structs_out.get(r["name"])
            if not hint or not st or not st.get("in_scope") or st.get("value") is None:
                continue
            cell = _cell(st["value"], r["path"])
            hit = hint.type in (StructureType.DP_1D, StructureType.DP_2D) and cell not in DP_UNSET
            events.append({"kind": "structure_read", "name": r["name"], "path": r["path"], "hit": hit})
        for lk in raw.get("lookups", []):
            hint = hints.get(lk["name"])
            st = structs_out.get(lk["name"])
            if not hint or not st or not st.get("in_scope") or st.get("value") is None:
                continue
            keys = {_key(p[0]) for p in st["value"]} if hint.type == StructureType.HASH_MAP \
                else {_key(x) for x in st["value"]}
            events.append({"kind": "map_lookup", "name": lk["name"], "key": lk["key"],
                           "found": _key(lk["key"]) in keys})
        prev_structs = structs_out

        # --- views -----------------------------------------------------------
        views: dict[str, Any] = {}
        if cs_view:
            outer_first = [_frame(f) for f in reversed(frames)]
            if include:
                outer_first = [f for f in outer_first if f["fn_name"] in include]
            views["call_stack"] = {"frames": outer_first[-max_depth:], "depth": len(frames)}
        if bt_view and bt_view.hint_variable:
            raw_path = raw.get("paths", {}).get(bt_view.hint_variable)
            in_scope = raw_path is not None
            path = raw_path if isinstance(raw_path, list) else ([] if raw_path is None else list(raw_path))
            if prev_path is None or not in_scope:
                # appearing / disappearing is not a push or pop
                pev, action, changed = [], "none", None
            else:
                pev, action, changed = path_events(prev_path, path)
            events.extend(pev)
            snap: dict[str, Any] = {"path": path, "depth": len(path), "last_action": action, "in_scope": in_scope}
            if changed is not None:
                snap["changed_index"] = changed
            views["backtrack_path"] = snap
            prev_path = path if in_scope else None

        steps.append({
            "step": i,
            "line": raw["line"],
            "file": "main.cpp",
            "stdout_so_far": _nl(raw.get("stdout", "")),
            "stderr_so_far": _nl(raw.get("stderr", "")),
            "locals": locals_out,
            "structures": structs_out,
            "views": views,
            "events": events,
        })
        prev_ids = cur_ids
    return steps


def build_response(req: TraceRequest, envelope: dict, trace_id: str, command: str) -> dict:
    resp: dict[str, Any] = {"trace_id": trace_id, "steps": [], "truncated": False, "command": command,
                            "program_stdout": None, "exit_code": None}
    comp = envelope.get("compile", {})
    if not comp.get("ok"):
        errs = comp.get("errors") or []
        if errs:
            msg = "\n".join(f"line {e['line']}: {e['message']}" for e in errs[:5])
            resp["error"] = {"phase": "compile", "message": msg, "line": errs[0]["line"]}
        else:
            resp["error"] = {"phase": "compile", "message": (comp.get("output") or "compilation failed")[-2000:]}
        return resp

    plain = envelope.get("plain", {})
    trace = envelope.get("trace", {})
    lines = trace.get("lines", [])
    raw_steps = [l for l in lines if l.get("kind") == "step"]
    footer = next((l for l in lines if l.get("kind") == "footer"), None)
    fatal = next((l for l in lines if l.get("kind") == "fatal"), None)

    resp["steps"] = build_steps(req, raw_steps)
    resp["program_stdout"] = _nl(plain.get("stdout")) if not plain.get("timed_out") else None
    resp["exit_code"] = plain.get("exit_code")
    last_line = raw_steps[-1]["line"] if raw_steps else None

    if plain.get("timed_out"):
        resp["truncated"] = True
        resp["truncation_reason"] = "timeout"
        resp["error"] = {
            "phase": "run",
            "message": (f"Time limit exceeded: the program ran longer than {req.limits.time_ms} ms "
                        f"and was killed. Showing the first {len(resp['steps'])} traced steps."),
            "line": last_line,
        }
    elif footer and footer.get("truncated"):
        resp["truncated"] = True
        resp["truncation_reason"] = footer.get("reason") or "max_steps"
    elif not footer:
        resp["truncated"] = True
        resp["truncation_reason"] = "trace_budget"

    sig = (footer or {}).get("signal") or (raw_steps[-1].get("signal") if raw_steps else None)
    if sig and "error" not in resp:
        resp["error"] = {"phase": "run", "line": last_line,
                         "message": f"Runtime error: {sig} — {SIGNAL_TEXT.get(sig, 'program crashed')}"
                                    + (f" at line {last_line}." if last_line else ".")}
    if fatal and "error" not in resp:
        resp["error"] = {"phase": "trace", "message": "Tracer failed: " + fatal.get("message", "unknown error"),
                         "line": last_line}
    if not raw_steps and "error" not in resp:
        resp["error"] = {"phase": "trace", "message": "The tracer produced no steps. " + trace.get("log", "")[-400:]}
    return resp
