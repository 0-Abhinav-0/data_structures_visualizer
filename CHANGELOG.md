# Changelog

## 0.1.0: Phase 1, tracing foundation (2026-12-12)

First milestone of TraceLab. The trace schema is locked and verified by CLI dumps
of T1 and T2 (`docs/phase1/`). No UI yet, as the build order requires.

### Added
- **Locked contract** in `packages/types/src/index.ts`: `StructureType` (v1/v2/v3
  values kept so the API won't break later), `ViewType`, `StructureHint`, `ViewHint`,
  `TraceRequest`, `TraceStep`, `TraceEvent`, `CallFrame`, `StructureState`,
  responses. Mirrored in `backend/app/schema.py`, with a contract test that fails
  on drift.
- **Sandbox** (`sandbox/`): Debian image with g++ + gdb. Each request gets a
  throwaway container with no network, a read-only rootfs plus `/tmp` tmpfs,
  a non-root user, all capabilities dropped, `no-new-privileges`, Docker's default
  seccomp profile, and memory, pid, CPU and file-size limits.
- **GDB tracer** (`sandbox/tracer/trace.py`) emitting NDJSON snapshots per statement:
  line, frames with unique ids, args/locals, hinted structures, backtrack path,
  watched vars, reads/lookups, stdout/stderr so far.
- **Driver** (`sandbox/tracer/driver.py`): compile, untraced run (true stdout, exit
  code, time-limit verdict), DWARF statement table, traced run. The same code path
  runs in Docker and in local dev mode.
- **API** (`backend/app/main.py`): `POST /api/trace`, `GET /api/trace/{id}/step/{n}`,
  `POST /api/validate`, `GET /api/health`.
- **Validator**: requires `main()`, checks that hint variables exist (comments and
  strings are ignored) and that the hinted type matches the declared type, with a
  clear line-numbered error. Also checks the `ordered` flag, rejects v2/v3 types,
  and offers name-heuristic suggestions (never auto-applied).
- **Post-processor**: derives every `TraceEvent` by diffing snapshots: `var_write`,
  `structure_write` (per cell path), `structure_read` with DP cache `hit`,
  `stack_push/pop`, `queue_push/pop`, `map_insert/erase/lookup`,
  `frame_push/pop/update`, `return_value`, `path_push/pop/replace`.
  Each step is self-contained.
- **Errors and limits**: compile errors with line numbers, runtime signals
  (e.g. SIGSEGV at line N), time-limit kill with a truncated trace,
  `max_steps` cap, and a trace wall-clock budget.
- **CLI** (`backend/cli.py`) for readable step dumps and full JSON export.
- **Examples** T1–T7 in `/examples`; T2 uses a memoised n×4 DP (Ninja's
  training) as a stand-in for the `maximumPoints` program.
- **Tests**: 32 passing: contract, validator, event diffing, API, and end-to-end
  acceptance tests T1–T7.

### Fixed during verification
- One-line loops ran as a single step, because gdb `step` only stops on a new
  line number. The tracer now breaks on every DWARF statement fragment, read
  with `objdump`, since gdb merges same-line entries.
- Recursive calls at the same depth were treated as one frame. Calls are now
  counted with entry breakpoints, so every invocation gets a unique `frame_id`.
- Containers showed garbage before their constructor finished and freed memory
  after their destructor ran (on `return` lines and after the closing `}`).
  Both are now reported as out of scope.
- `int x = f();` showed uninitialised memory mid-line. Only `for (...)` header
  scalars are visible before their line completes.
- Hinted structures were double-reported as `var_write`.

### Known gaps
- Docker sandbox path not yet run end to end (no Docker on the dev machine).
  Verified with `TRACELAB_EXECUTOR=local`.
- Phase 2 (Next.js UI, Monaco, player, Array1D renderer) is next.
