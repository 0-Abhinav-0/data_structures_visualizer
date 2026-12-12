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


def _kill_tree(p: subprocess.Popen) -> None:
    """Kill a process and all its descendants (driver → gdb → program)."""
    if os.name == "nt":
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(p.pid)], capture_output=True)
    else:
        import signal

        try:
            os.killpg(p.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass
    try:
        p.wait(timeout=10)
    except subprocess.TimeoutExpired:
        p.kill()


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
        out_path = job_dir / "driver.out"
        # Output goes to a file, not a pipe: on timeout gdb (a grandchild) could
        # keep a pipe open and block us forever (learn.txt #45). The whole
        # process tree is killed on timeout.
        group = (
            {"creationflags": subprocess.CREATE_NEW_PROCESS_GROUP}
            if os.name == "nt"
            else {"start_new_session": True}
        )
        try:
            with open(out_path, "wb") as out, open(job_dir / "driver.err", "wb") as err:
                p = subprocess.Popen([sys.executable, str(DRIVER), mode, str(job_dir), str(work)],
                                     stdout=out, stderr=err, **group)
                try:
                    p.wait(timeout=TRACE_WALL_MS / 1000 + 60)
                except subprocess.TimeoutExpired as exc:
                    _kill_tree(p)
                    raise ExecutorError("sandbox timed out and was killed") from exc
            return _parse(out_path.read_bytes())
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
            find_docker(), "run", "--rm", "-i", "--name", name,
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
                err = p.stderr.decode("utf-8", "replace")
                if "docker_engine" in err or "Cannot connect to the Docker daemon" in err:
                    raise ExecutorError("the Docker engine is not running. Start Docker Desktop "
                                        "and wait for 'Engine running'.")
                if "Unable to find image" in err or "pull access denied" in err:
                    raise ExecutorError(f"sandbox image {self.image} not found. Build it with: "
                                        "docker build -t tracelab-sandbox:latest sandbox/")
                raise ExecutorError("sandbox failed: " + err[-500:])
            return _parse(p.stdout)
        except subprocess.TimeoutExpired as exc:
            subprocess.run([find_docker(), "kill", name], capture_output=True)
            raise ExecutorError("sandbox timed out and was killed") from exc
        finally:
            shutil.rmtree(job_dir, ignore_errors=True)


def _docker_candidates() -> list[Path]:
    """Standard Docker Desktop install folders (per-user and all-users) on Windows."""
    out = []
    for base in (os.environ.get("LOCALAPPDATA"), os.environ.get("ProgramFiles")):
        if base:
            out.append(Path(base) / "Programs" / "DockerDesktop" / "resources" / "bin" / "docker.exe")
            out.append(Path(base) / "Docker" / "Docker" / "resources" / "bin" / "docker.exe")
    return out


def find_docker() -> str:
    """Path to the docker CLI.

    A terminal opened before Docker was installed has a stale PATH, so
    `docker` alone fails with WinError 2. Fall back to the standard install
    folders, and if Docker really is missing, say so in plain words.
    """
    override = os.environ.get("TRACELAB_DOCKER")
    if override:
        return override
    found = shutil.which("docker")
    if found:
        return found
    for cand in _docker_candidates():
        if cand.is_file():
            return str(cand)
    raise ExecutorError("docker was not found. Install Docker Desktop, or if it is already installed, "
                        "restart this terminal so it picks up the new PATH (or set TRACELAB_DOCKER "
                        "to the full path of docker.exe).")


def get_executor():
    kind = os.environ.get("TRACELAB_EXECUTOR", "docker").lower()
    if kind == "local":
        return LocalExecutor()
    if kind == "docker":
        return DockerExecutor()
    raise ExecutorError(f"unknown TRACELAB_EXECUTOR={kind!r}")


def display_command(std: str) -> str:
    return (f"g++ -std={std} -g -O0 -ftrivial-auto-var-init=zero main.cpp prelude.cpp -o prog && "
            "gdb -batch -x trace.py ./prog")
