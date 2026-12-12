# TraceLab

An execution visualizer for C++ DSA code. Paste a program and its stdin,
pick which variables to visualize (and as what), and TraceLab compiles and runs
it in a sandbox, records every step, and replays it, showing **what changes at
each line**: cells written, cache hits, stack pushes, map inserts, call frames
nesting and popping.

> **Status: 2.0.0.** v1 (all five build phases) plus five v2 structures:
> **linked list, binary tree, graph, heap / priority queue, recursion tree**.
> See [CHANGELOG.md](CHANGELOG.md) and [learn.txt](learn.txt).
>
> | Key | Action |
> |---|---|
> | → / ← | next / previous step (Shift: 10 steps) |
> | Space | play / pause |
> | Home / End | first / last step |
>
> Type a step number in the player to jump there. Toggle light/dark in the top
> bar; **Export** downloads the trace as JSON.

## Reading the renderers

| Structure | What you see |
|---|---|
| Array 1D / String | cells with indices; a written cell flashes and keeps an accent border for that step; dashed outline = the next line reads it |
| DP 1D / DP 2D | "—" = not computed yet (`-1`); filled = computed; **arrows into a written cell come from the cells it was computed from**; green **HIT** = memo cache hit; **base** = written with no inputs |
| Stack | top at the top; pushes slide in, pops leave in red |
| Queue | front on the left; pushes enter from the right, pops leave on the left in red |
| Hash map / set | inserts fade in, updates flash (with the old value), erases fade out red, lookups outline the row or show "not found"; `std::map` keeps sorted order (**sorted** tag) |
| Array 2D overlays | `visited` dims cells (from `vis`/`visited`/`seen`/`used` or a boolean grid itself); `window` brackets rows `[l..r]` (from `l/r`, `left/right`, `lo/hi`, `start/end`); `distance`/`parent`/`indegree` put a corner number from `dist`/`parent`/`indeg` (same shape, in scope or added to Watch) |
| Linked list | `ListNode* head` or `std::list`; one row per chain of `next` links; `head`, `curr`, `prev`… are tags on their nodes (pointers to null listed below); changed links light up, new nodes fade in; detached parts (mid-reversal) stay visible; cycles are reported |
| Binary tree | `TreeNode* root`; the whole tree from the outermost `root`, in-order layout; inside recursive calls the call's own pointer is tagged (`root (insert)`) and the path to it highlighted |
| Graph | adjacency list / `vector<int> adj[N]` / weighted pairs / `map<int, vector<int>>` / 0-1 matrix; stable circle layout; new edges draw in; "exploring" marks the node whose neighbours are read; overlay from a per-node array: `visited`, `distance` (`d=…`), `parent`, `indegree` |
| Heap | `priority_queue` (min-heap detected from `greater<>`) or a vector with `make_heap`; tree + array together, top marked, a pop shows the value that left |
| Recursion tree | hint = the **function name** (e.g. `fib`); one node per call: filled = running, dashed = waiting for a call it made, grey = returned with `= value` |

| View | What you see |
|---|---|
| Call stack | main at the top, the running call at the bottom (accent); calls slide in, returns slide out and their value lands on the caller's card and line; **hover a card** to highlight its line, **click** to jump there; "only these functions" / "max depth" filter it, and hidden frames are counted |
| Backtracking path | `[a] → [b] → [c]` chips; push slides in, pop flies out red, replace swaps in place |
| Editor | `◀ ran` = line that caused what you see, `next` = line about to run, small ring = a caller waiting there, "got 70 from f" = a value just returned here |

DP dependencies come from the trace itself: every dp cell a call reads, plus
the cell each finished child call computed or hit, feeds the next cell that
call writes. That gives the right arrows for both memoised recursion and
bottom-up tables, without guessing the recurrence.

```
/frontend         Next.js 14 UI (Monaco, player, renderers)
/packages/types   locked TypeScript contract (single source of truth)
/backend          FastAPI app, validator, post-processor, CLI, tests
/sandbox          Dockerfile + tracer (driver.py, trace.py, prelude.cpp)
/examples         T1–T7 acceptance programs + requests (also the UI's Examples menu)
/docs/phase1      CLI dumps of T1 and T2 used to verify the schema
```

## Quick start (UI)

You need two terminals, Docker Desktop running ("Engine running"), and once:
`docker build -t tracelab-sandbox:latest sandbox/` from the repo root.

```bash
# terminal 1: API (from /backend, after the setup below)
.venv/Scripts/python -m uvicorn app.main:app --port 8000 --reload

# terminal 2: UI (from the repo root)
npm install          # first time only
npm run dev          # http://localhost:3000
```

Open http://localhost:3000, pick an example (or paste code), choose what to
visualize under **Input → Structures**, and press **Run**. Step with the
arrows, press play, or drag the timeline. **Edit** leaves replay mode.

Reading a step: in the editor, **◀ ran** (solid) is the line that caused what
you see, and **next** (outlined) is the line about to run. The strip above the
visualization says the same in words, e.g. `Line 6 ran · arr[0]: 2 → 4`.
Drag the divider between code and visualization to resize, and use **A− / A+**
in the editor for text size.

The UI proxies `/api/*` to `TRACELAB_API_URL` (default `http://127.0.0.1:8000`),
so the browser only talks to one origin. The Monaco editor itself is loaded
from a CDN, so the page needs internet access.

## Run the backend

Requirements: Python 3.11+, and either Docker (recommended) or `g++` + `gdb`
(with Python support) on your PATH.

```bash
cd backend
python -m venv .venv
.venv/Scripts/activate            # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
```

**With the Docker sandbox (default, safe):**

```bash
docker build -t tracelab-sandbox:latest ../sandbox
uvicorn app.main:app --port 8000
```

**Without Docker (development only):**

```bash
TRACELAB_EXECUTOR=local uvicorn app.main:app --port 8000
```

`TRACELAB_EXECUTOR=local` runs the user's program **directly on your machine
with no isolation**. Use it only with code you trust. It is never the default.

**CLI trace dump** (no server needed):

```bash
TRACELAB_EXECUTOR=local python cli.py ../examples/t1_array.json
TRACELAB_EXECUTOR=local python cli.py ../examples/t2_dp.json --json t2.json --steps 0:40
```

**Tests:**

```bash
pytest                              # unit + contract tests (no compiler needed)
TRACELAB_EXECUTOR=local pytest      # + end-to-end acceptance tests T1–T7
TRACELAB_EXECUTOR=docker pytest     # same, inside the real sandbox, + isolation tests

cd ../frontend && npx vitest run    # trace-analysis unit tests (real trace fixtures)
```

**Browser end-to-end suite** (89 checks; needs the UI + API running and a
local Chrome or Edge):

```bash
cd frontend
npm run e2e                          # against http://127.0.0.1:3000 + :8000
npm run e2e -- views polish          # only some suites
TRACELAB_UI_URL=http://127.0.0.1:3001 TRACELAB_API_URL=http://127.0.0.1:8001 npm run e2e
```

Suites: `flow`, `sync`, `layout` (both themes × 5 window sizes), `renderers`,
`views`, `polish`. Screenshots go to `frontend/e2e/out/`; the exit code is 1 on
any failure. Set `CHROME_PATH` if the browser isn't found.

If you run `npm run dev` while building, give the build its own folder so the
two don't overwrite each other: `NEXT_DIST_DIR=.next-test npm run build`.

On Windows, Docker Desktop with the WSL 2 backend works. If `docker` isn't found
in an already-open terminal, open a new one so it picks up the updated PATH.

| Env var | Default | Meaning |
|---|---|---|
| `TRACELAB_EXECUTOR` | `docker` | `docker` or `local` (unsafe, dev only) |
| `TRACELAB_SANDBOX_IMAGE` | `tracelab-sandbox:latest` | sandbox image |
| `TRACELAB_TRACE_WALL_MS` | `20000` | wall-clock budget for the traced run |
| `TRACELAB_MAX_CONCURRENCY` | `4` | parallel sandboxes |
| `TRACELAB_CORS_ORIGINS` | `http://localhost:3000` | comma-separated |
| `TRACELAB_DOCKER` | auto | full path to `docker.exe` if it isn't on PATH |
| `TRACELAB_API_URL` (frontend) | `http://127.0.0.1:8000` | where the UI proxies `/api/*` |

## API

| Endpoint | Purpose |
|---|---|
| `POST /api/trace` | body `TraceRequest` → `{trace_id, steps, truncated, truncation_reason?, error?, command, program_stdout, exit_code}`. Returns **422** with `error.phase = "validate"` when a hint is wrong; nothing is executed. |
| `GET /api/trace/{id}/step/{n}` | one `TraceStep` (for lazy loading; traces are kept in a small in-memory LRU) |
| `POST /api/validate` | `{source, structures?, views?}` → `{ok, errors[{line,message}], warnings, suggestions}`. Static checks + `g++ -fsyntax-only` in the sandbox. `?syntax=false` skips the compile (fast, used while typing). |
| `GET /api/health` | liveness + active executor |

Validation, before anything runs:
- `main()` must exist (v1 traces full programs)
- every `hint_variable` must appear in the source (comments and strings don't count)
- the hinted type must match the declaration: `dp_2d` on `vector<int> dp` is rejected with
  *"dp_2d expects a 2-D container (vector<vector<T>> or T[N][M]), but `dp` is declared as vector<int> (1-D) on line 6."*
- `ordered` must agree with `map`/`set` vs `unordered_*`
- v2/v3 structure types are rejected

`suggestions` implements the v1 name heuristic (`dp`, `arr`, `mat`, `st`, `q`,
`seen`, …). The UI may pre-fill an empty hint with a "detected: dp" tag, but the
backend never applies a suggestion itself. Selection stays manual.

## How the tracer works

```
backend (FastAPI)                     sandbox container (no network, read-only, non-root)
─────────────────                     ──────────────────────────────────────────────────
validate.py  ──static checks──▶ 422
executor.py  ──docker run──────────▶  driver.py
                                       1. g++ -std=c++17 -g -O0 -ftrivial-auto-var-init=zero main.cpp prelude.cpp -o prog
                                       2. plain run (time limit, rlimits) → real stdout, exit code, TLE verdict
                                       3. objdump --dwarf=decodedline → every is_stmt address of main.cpp
                                       4. gdb -batch -x trace.py ./prog
                                            · breakpoint on every statement address (not prologues)
                                            · `continue` between them; one raw snapshot per stop → NDJSON
postprocess.py ◀──envelope (JSON)────
  diff consecutive snapshots → TraceEvents, shape StructureState, collapse no-op stops
```

Design decisions (each one fixes a bug found while verifying T1–T7):

- **Statement breakpoints, not `step`.** gdb's `step` only stops when the line
  number changes, so `for (int i = 0; i < 3; i++) arr[i] *= 2;` would finish
  in one step. gdb also merges same-line entries in its own line table, so the
  driver reads the raw DWARF table with `objdump` and breaks on every
  fragment (init / condition / body / increment). Library code runs at full
  speed in between.
- **Frame identity.** Recursive calls at the same depth reuse the same stack
  address, so depth or address can't tell `f(1)` apart from the `f(0)` that
  replaces it. Internal breakpoints on every user function's entry count the
  calls, and each invocation gets a unique `frame_id`.
- **Return values.** A `FinishBreakpoint` per frame captures the real return
  value (not a register guess), giving `frame_pop.return_value`.
- **No garbage values.** A variable whose declaration hasn't finished, or a
  container whose destructor has started, is reported as not in scope instead
  of showing uninitialised or freed memory. Loop variables in a `for (...)`
  header are visible from the second fragment of the line. A local declared
  without a value (`int n;`) stays hidden until the program writes it, afresh
  on every loop iteration.
- **Reproducible.** The same program and input always give the same trace.
  Leftover stack memory is random from run to run (ASLR), so programs are
  compiled with `-ftrivial-auto-var-init=zero`; the tracer recognises that
  zero fill, so it never shows up as a fake write. Tests trace examples twice
  and compare.
- **Exact `stdout_so_far`.** `prelude.cpp` is linked as a separate translation
  unit (your line numbers never move) and makes stdout and stderr unbuffered,
  even with `ios::sync_with_stdio(false)`.
- **Reads.** For `dp[i][j]`-style accesses and `m.count(k)` / `m.find(k)` /
  `m[k]` on the current line, index and key expressions are evaluated with a
  small side-effect-free evaluator (no calls, no `++`, no assignment).
  `hit` is true when a DP cell is already computed (not `-1`).
- **Truncation.** The tracer streams NDJSON line by line, so a killed tracer
  still leaves a usable partial trace. `truncation_reason` is `max_steps`,
  `timeout` (the untraced run exceeded `limits.time_ms`) or `trace_budget`.

## Trace schema

The contract lives in [`packages/types/src/index.ts`](packages/types/src/index.ts).
[`backend/app/schema.py`](backend/app/schema.py) mirrors it, and
`tests/test_contract.py` fails if the enum values, event kinds or `TraceStep`
keys drift apart.

Timing convention for each `TraceStep`:
- the program is paused **before** `line` runs
- `var_write`, `structure_write`, push/pop, insert/erase and frame events
  describe what changed since the previous step (the previous line's effect)
- `structure_read` and `map_lookup` describe what `line` is about to read
- every step carries full state (`locals`, `structures`, `views`), so step N
  renders without replaying 0..N-1

`StructureState.value` shapes: `array_1d`/`dp_1d` → `any[]`, `array_2d`/`dp_2d`
→ `any[][]`, `string` → `string`, `stack` → bottom→top, `queue` → front→back,
`hash_map` → `[key, value][]`, `hash_set` → `any[]`. When `in_scope` is false the
UI must show "not found in scope at this step". Large containers are clipped
(256 elements per dimension for 1-D, 64×64 for 2-D) with `truncated: true` and
the real `length`.

See [`docs/phase1/t1_dump.txt`](docs/phase1/t1_dump.txt),
[`docs/phase1/t1_trace.json`](docs/phase1/t1_trace.json) and
[`docs/phase1/t2_dump.txt`](docs/phase1/t2_dump.txt) for real output.

## Adding a new StructureType

1. **Contract.** The enum value already exists in `packages/types` and `schema.py`.
   Add it to `V1_STRUCTURE_TYPES` (both files) and document its `value` shape
   on `StructureState`. (Per the spec, check with the project owner before
   enabling anything beyond the v1 list.)
2. **Validator** (`backend/app/validate.py`). Teach `classify()` the C++
   declaration and add the accepted kinds to `ACCEPT` and `EXPECTED_TEXT`.
3. **Tracer hook** (`sandbox/tracer/trace.py`). Most types need nothing,
   because `to_py()` already converts any libstdc++ container through gdb's
   pretty printers. Add code only for reads (`scan_reads`) or for pointer-based
   structures (linked lists and trees need a pointer walk with a node cap).
4. **Normaliser + events** (`backend/app/postprocess.py`). Add shape checks in
   `normalize()` and a diff in `structure_events()` that emits existing event
   kinds where possible.
5. **Renderer** (frontend, Phase 2+). Add one component that takes
   `StructureState` + `TraceEvent[]`.
6. **Tests.** Add an example under `/examples` and an acceptance test.

## Security model

See [`sandbox/README.md`](sandbox/README.md). In short: user code never runs in
the API process. In production every request gets a throwaway container with no
network, a read-only root filesystem (writable `/tmp` tmpfs only), a non-root
user, all capabilities dropped, `no-new-privileges`, Docker's default seccomp
profile, and memory, pid, file-size and CPU limits. It is killed when the
wall-clock budget runs out.
