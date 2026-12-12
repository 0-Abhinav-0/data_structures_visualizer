# TraceLab sandbox

Everything that touches user code lives here and runs inside this image.

| File | Role |
|---|---|
| `Dockerfile` | Debian slim + g++, gdb, python3, util-linux (`prlimit`); non-root user 10001 |
| `tracer/driver.py` | entry point: compile → plain run → DWARF statement table → traced run; prints one JSON envelope |
| `tracer/trace.py` | gdb Python script; emits one NDJSON raw snapshot per paused statement |
| `tracer/prelude.cpp` | linked beside `main.cpp`; unbuffers stdout/stderr so `stdout_so_far` is exact |

```bash
docker build -t tracelab-sandbox:latest sandbox/
```

## Isolation (applied by `backend/app/executor.py`)

| Control | Setting |
|---|---|
| Network | `--network none` |
| Filesystem | `--read-only`; only `/tmp` is writable (`tmpfs`, 64 MB, `nosuid,nodev`); job files are mounted **read-only** at `/job` |
| User | `--user 10001:10001` (no shell, owns nothing in the image) |
| Privileges | `--cap-drop ALL`, `--security-opt no-new-privileges` |
| Syscalls | Docker's **default seccomp profile** (always applied unless overridden; blocks ~44 dangerous syscalls such as `mount`, `kexec_load`, `bpf`, and `ptrace` of non-children on older kernels) |
| Memory | `--memory` = program limit + 128 MB for gdb, `--memory-swap` equal (no swap); program `RLIMIT_AS` = `limits.memory_mb` via `prlimit` |
| CPU | `--cpus 1`; program `RLIMIT_CPU` ≈ `limits.time_ms`; plain run killed at `limits.time_ms` wall |
| Processes | `--pids-limit 64` (fork bombs); `--init` so PID 1 reaps zombies (otherwise killed fork children keep counting toward the pid limit and starve the traced run) |
| Files | `--ulimit fsize=32MB`, `--ulimit nofile=64` |
| Wall clock | container killed (`docker kill`) after `TRACELAB_TRACE_WALL_MS` + 60 s; tracer stops itself at `TRACELAB_TRACE_WALL_MS` |

gdb needs `ptrace` on its own child, which the default seccomp profile allows
on kernels ≥ 4.8. `personality()` (used to turn off ASLR) is blocked, so the
tracer runs with randomization on and relocates the DWARF addresses by the
runtime slide of `main`.

## Verification

Verified on Docker Desktop 29.10 (WSL2 kernel 6.6): `TRACELAB_EXECUTOR=docker pytest`
gives **34 passed**, covering T1–T7 plus `tests/test_sandbox.py`, which traces
[`examples/sandbox_escape.cpp`](../examples/sandbox_escape.cpp) and a memory
bomb:

| Attempt | Result |
|---|---|
| run as root | runs as uid 10001 |
| write `/etc`, `/sandbox` (tracer), `/job` (inputs) | blocked |
| TCP connect to 8.8.8.8 | blocked |
| fork 200 children | capped at ~61 |
| allocate 4 GB with a 64 MB limit | `bad_alloc` → abort, reported as a run error |

Re-run it after any change to the Dockerfile, `executor.py` or `driver.py`.

## Known gaps / TODO

- A tighter custom seccomp allowlist (instead of Docker's default) is planned.
  It must allow `ptrace` for gdb, so it needs testing against the real tracer.
- Consider gVisor (`--runtime=runsc`) for an extra kernel boundary in production.
