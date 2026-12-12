"""Runs the sandbox driver. User code is NEVER executed in this process.

TRACELAB_EXECUTOR=docker (default)  one throwaway container per request.
TRACELAB_EXECUTOR=local             runs sandbox/tracer/driver.py directly on
                                    this machine. UNSAFE: no isolation at all.
                                    For local development and tests only.
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
DRIVER = ROOT / "sandbox" / "tracer" / "driver.py"
IMAGE = os.environ.get("TRACELAB_SANDBOX_IMAGE", "tracelab-sandbox:latest")
TRACE_WALL_MS = int(os.environ.get("TRACELAB_TRACE_WALL_MS", "20000"))
ENVELOPE_CAP = 64 * 1024 * 1024


class ExecutorError(RuntimeError):
    pass


@dataclass
class Job:
    source: str
    stdin: str
    std: str
    limits: dict[str, int]
    tracer: dict[str, Any]


def _write_job(job: Job, mode: str) -> Path:
    d = Path(tempfile.mkdtemp(prefix="tracelab-job-"))
    (d / "main.cpp").write_text(job.source, encoding="utf-8")
    (d / "stdin.txt").write_text(job.stdin, encoding="utf-8")
    (d / "job.json").write_text(json.dumps({
        "mode": mode,
        "std": job.std,
        "limits": job.limits,
        "tracer": job.tracer,
        "trace_wall_ms": TRACE_WALL_MS,
    }), encoding="utf-8")
    os.chmod(d, 0o755)
    for f in d.iterdir():
        os.chmod(f, 0o644)
    return d


def _parse(stdout: bytes) -> dict[str, Any]:
    text = stdout[-ENVELOPE_CAP:].decode("utf-8", "replace").strip()
    last = text.splitlines()[-1] if text else ""
    try:
        return json.loads(last)
    except ValueError as exc:
        raise ExecutorError("sandbox returned no result: " + text[-500:]) from exc


class LocalExecutor:
    name = "local"

    def run(self, job: Job, mode: str = "trace") -> dict[str, Any]:
        job_dir = _write_job(job, mode)
        work = Path(tempfile.mkdtemp(prefix="tracelab-work-"))
        try:
            p = subprocess.run([sys.executable, str(DRIVER), mode, str(job_dir), str(work)],
                               capture_output=True, timeout=TRACE_WALL_MS / 1000 + 60)
            return _parse(p.stdout)
        except subprocess.TimeoutExpired as exc:
            raise ExecutorError("sandbox timed out") from exc
        finally:
            shutil.rmtree(job_dir, ignore_errors=True)
            shutil.rmtree(work, ignore_errors=True)


class DockerExecutor:
    name = "docker"

    def __init__(self, image: str = IMAGE):
        self.image = image

    def command(self, job_dir: Path, name: str, memory_mb: int, mode: str) -> list[str]:
        mem = f"{max(memory_mb, 128) + 128}m"  # gdb itself needs headroom above the program limit
        return [
            "docker", "run", "--rm", "-i", "--name", name,
            "--init",  # PID 1 reaps zombies, else killed fork children eat the pids limit
            "--network", "none",
            "--read-only", "--tmpfs", "/tmp:rw,exec,nosuid,nodev,size=64m",
            "--memory", mem, "--memory-swap", mem,
            "--pids-limit", "64", "--cpus", "1",
            "--cap-drop", "ALL",
            "--security-opt", "no-new-privileges",
            "--user", "10001:10001",
            "--ulimit", "nofile=64:64", "--ulimit", "fsize=33554432",
            "-v", f"{job_dir}:/job:ro",
            self.image, mode, "/job", "/tmp/work",
        ]

    def run(self, job: Job, mode: str = "trace") -> dict[str, Any]:
        job_dir = _write_job(job, mode)
        name = "tracelab-" + uuid.uuid4().hex[:12]
        try:
            p = subprocess.run(self.command(job_dir, name, job.limits["memory_mb"], mode),
                               capture_output=True, timeout=TRACE_WALL_MS / 1000 + 60)
            if p.returncode != 0 and not p.stdout:
                raise ExecutorError("sandbox failed: " + p.stderr.decode("utf-8", "replace")[-500:])
            return _parse(p.stdout)
        except subprocess.TimeoutExpired as exc:
            subprocess.run(["docker", "kill", name], capture_output=True)
            raise ExecutorError("sandbox timed out and was killed") from exc
        finally:
            shutil.rmtree(job_dir, ignore_errors=True)


def get_executor():
    kind = os.environ.get("TRACELAB_EXECUTOR", "docker").lower()
    if kind == "local":
        return LocalExecutor()
    if kind == "docker":
        return DockerExecutor()
    raise ExecutorError(f"unknown TRACELAB_EXECUTOR={kind!r}")


def display_command(std: str) -> str:
    return (f"g++ -std={std} -g -O0 main.cpp prelude.cpp -o prog && "
            "gdb -batch -x trace.py ./prog")
