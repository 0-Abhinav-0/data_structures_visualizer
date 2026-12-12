"""Executor robustness. Local mode only (it runs the driver on this machine)."""
import os
import time
from pathlib import Path

import pytest

from app import executor
from app.executor import ExecutorError, Job, LocalExecutor
from app.service import tracer_config
from cli import load_request

pytestmark = pytest.mark.skipif(os.environ.get("TRACELAB_EXECUTOR") != "local", reason="runs the local driver")


def test_timeout_kills_the_whole_tree_and_returns(monkeypatch):
    """A stuck run must end promptly, not wait on a pipe held open by gdb (learn.txt #45)."""
    req = load_request(Path(__file__).resolve().parents[2] / "examples" / "t7_timeout.json")
    job = Job(req.source, req.stdin, req.std, req.limits.model_dump(), tracer_config(req))
    monkeypatch.setattr(executor, "TRACE_WALL_MS", -57_000)  # outer timeout = 3 s
    start = time.monotonic()
    with pytest.raises(ExecutorError, match="timed out"):
        LocalExecutor().run(job)
    assert time.monotonic() - start < 30
