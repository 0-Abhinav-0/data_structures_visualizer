"""Request → validated job → sandbox → contract response. Shared by API and CLI."""
from __future__ import annotations

import os
import threading
import uuid
from collections import OrderedDict
from typing import Any, Optional

from .executor import ExecutorError, Job, display_command, get_executor
from .postprocess import build_response
from .schema import TraceRequest, ValidateRequest, ValidateResponse, ViewType
from .validate import validate

MAX_CONCURRENCY = int(os.environ.get("TRACELAB_MAX_CONCURRENCY", "4"))
_slots = threading.BoundedSemaphore(MAX_CONCURRENCY)


class TraceStore:
    """Small in-memory LRU so long traces can be fetched step-by-step."""

    def __init__(self, capacity: int = 32):
        self.capacity = capacity
        self._data: "OrderedDict[str, dict]" = OrderedDict()
        self._lock = threading.Lock()

    def put(self, trace_id: str, resp: dict) -> None:
        with self._lock:
            self._data[trace_id] = resp
            self._data.move_to_end(trace_id)
            while len(self._data) > self.capacity:
                self._data.popitem(last=False)

    def get(self, trace_id: str) -> Optional[dict]:
        with self._lock:
            resp = self._data.get(trace_id)
            if resp is not None:
                self._data.move_to_end(trace_id)
            return resp


STORE = TraceStore()


def tracer_config(req: TraceRequest) -> dict[str, Any]:
    cs = next((v for v in req.views if v.type == ViewType.CALL_STACK), None)
    bt = next((v for v in req.views if v.type == ViewType.BACKTRACK_PATH), None)
    return {
        "structures": [{"name": h.hint_variable, "type": h.type.value} for h in req.structures],
        "paths": [bt.hint_variable] if bt and bt.hint_variable else [],
        "watch": list(dict.fromkeys(req.watch)),
        "capture_all_frames": cs is not None,
        "max_frames": (cs.max_depth if cs and cs.max_depth else 20),
    }


def run_validate(req: ValidateRequest, syntax: bool = True) -> ValidateResponse:
    res = validate(req.source, req.structures, req.views)
    if not syntax:
        return res
    try:
        with _slots:
            env = get_executor().run(Job(req.source, "", "c++17", {"time_ms": 2000, "memory_mb": 256,
                                                                   "max_steps": 1}, {}), mode="syntax")
        comp = env.get("compile", {})
        if not comp.get("ok"):
            from .schema import ValidateIssue

            diags = comp.get("errors") or [{"line": None, "message": comp.get("output", "")[-500:]}]
            res.errors.extend(ValidateIssue(line=d["line"], message=d["message"]) for d in diags)
            res.ok = False
    except (ExecutorError, OSError) as exc:
        from .schema import ValidateIssue

        res.warnings.append(ValidateIssue(line=None, message=f"Syntax check unavailable: {exc}"))
    return res


def run_trace(req: TraceRequest) -> tuple[int, dict]:
    """Returns (http_status, body)."""
    trace_id = uuid.uuid4().hex
    command = display_command(req.std)
    v = validate(req.source, req.structures, req.views)
    if not v.ok:
        first = v.errors[0]
        return 422, {
            "trace_id": trace_id, "steps": [], "truncated": False, "command": command,
            "error": {"phase": "validate", "message": first.message, "line": first.line},
            "errors": [e.model_dump() for e in v.errors],
        }
    job = Job(req.source, req.stdin, req.std, req.limits.model_dump(), tracer_config(req))
    try:
        with _slots:
            envelope = get_executor().run(job, mode="trace")
    except (ExecutorError, OSError) as exc:
        return 503, {"trace_id": trace_id, "steps": [], "truncated": False, "command": command,
                     "error": {"phase": "trace", "message": f"Sandbox unavailable: {exc}"}}
    resp = build_response(req, envelope, trace_id, command)
    if v.warnings:
        resp["warnings"] = [w.model_dump() for w in v.warnings]
    STORE.put(trace_id, resp)
    return 200, resp
