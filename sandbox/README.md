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
| Processes | `--pids-limit 64` (fork bombs) |
| Files | `--ulimit fsize=32MB`, `--ulimit nofile=64` |
| Wall clock | container killed (`docker kill`) after `TRACELAB_TRACE_WALL_MS` + 60 s; tracer stops itself at `TRACELAB_TRACE_WALL_MS` |

gdb needs `ptrace` on its own child, which the default seccomp profile allows
on kernels ≥ 4.8. `personality()` (used to turn off ASLR) is blocked, so the
tracer runs with randomization on and relocates the DWARF addresses by the
runtime slide of `main`.

## Known gaps / TODO

- **Not yet verified in Docker.** The development machine used for Phase 1 had
  no Docker. The same `driver.py` / `trace.py` code path was verified end to end
  with `TRACELAB_EXECUTOR=local` (MSYS2 g++ 15 / gdb 16 on Windows). Run
  `TRACELAB_EXECUTOR=docker pytest` on a Linux host before deploying.
- A tighter custom seccomp allowlist (instead of Docker's default) is planned.
  It must allow `ptrace` for gdb, so it needs testing against the real tracer.
- Consider gVisor (`--runtime=runsc`) for an extra kernel boundary in production.
