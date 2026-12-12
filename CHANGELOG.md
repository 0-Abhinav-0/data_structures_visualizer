# Changelog

## 2.0.0: Linked list, binary tree, graph, heap, recursion tree (2026-12-12)

Five structures from the spec's v2 list, enabled with the project owner's
approval. Union-find, trie and bitmask (v2) and segment tree (v3) stay off.

### Added
- **Linked list** (`ListNode* head`, or `std::list`): one row per chain of
  `next` links; the hinted variable and the running call's pointers (`curr`,
  `prev`, `nxt`…) are tags on their nodes, pointers to null are listed. While
  reversing, the detached part stays visible as its own row. Changed links light
  up, new nodes fade in; cycles are detected; `doubly` shows prev links.
- **Binary tree** (`TreeNode* root`): laid out by in-order position. The WHOLE
  tree is drawn from the outermost `root`; inside recursive calls the call's own
  pointer is tagged (`root (insert)`) and the path to it is highlighted.
- **Graph**: adjacency list (`vector<vector<int>>`, `vector<int> adj[N]`,
  weighted pairs), adjacency map (`map<int, vector<int>>`) or a 0/1 adjacency
  matrix, on a stable circle layout. New edges draw in; the node whose neighbours
  are being read is marked "exploring"; directed graphs get arrowheads;
  overlays from a per-node array: visited, distance (`d=…`), parent
  (tree edges highlighted), indegree.
- **Heap / priority queue**: the complete binary tree and the array together;
  min/max detected from the comparator (`greater<>` → min-heap); top marked;
  moved slots flash; a pop shows the value that left.
- **Recursion tree** (hint = the function name, e.g. `fib`): one node per call,
  built from the trace's call/return history: running (filled), waiting for a
  child (dashed), returned (`= value`).
- Five examples: list reversal, BST insert + in-order, graph BFS, k-th largest
  with a min-heap, Fibonacci recursion tree.
- Validator: pointer declarations, `std::list`, arrays of adjacency lists,
  adjacency maps, `priority_queue`, recursive-function detection (also used for
  "detected: fib" suggestions); clear errors for mismatches.
- Contract (additive): `V2_STRUCTURE_TYPES`, `SUPPORTED_STRUCTURE_TYPES`, and
  documented value shapes `LinkedListValue`, `BinaryTreeValue`, `GraphValue`,
  `HeapValue`, `RecursionTreeValue`.

### Fixed
- Tracer: a hint could resolve to a same-named global inside the C library
  (e.g. `root`); global lookups now accept only symbols from main.cpp.
- Tracer: a constructor's half-built `this` node is never shown.
- **Reproducible traces**: the same program and input now always give the
  same trace. Before, a local declared without a value (`int n;`) could show
  random leftover stack memory (e.g. `n = -921280384`), which also changed
  step counts between runs. Now:
  - programs are compiled with `-ftrivial-auto-var-init=zero` (shown in the
    command line), so leftover memory is never random;
  - a local appears only once its declaration has actually run, and one
    declared without an initializer stays hidden until the program writes it;
  - every execution of such a declaration (each loop iteration, each
    range-for element) starts fresh: no stale value from the previous
    iteration and no fake `x: 4 → 0` write from the zero fill;
  - two variables with the same name in one function are tracked separately.
- e2e: waits for conditions instead of fixed sleeps, and verifies the example
  actually loaded (a missed menu click had tested the previous example).

### Verified
- Backend: 72 tests in Docker, 71 in local mode (v2 acceptance tests check
  algorithm properties: the reversal keeps all nodes visible, the heap property
  holds at every step, fib(n) = fib(n-1) + fib(n-2) at every tree node; new
  tests trace examples twice and require identical results, and pin the
  hidden-until-written behaviour).
- Determinism: all 18 examples traced 3× (graph and BST 6–10×), identical.
- Frontend: type check, lint, 48 unit tests (layouts, change detection on real
  traces; fixtures regenerated).
- Browser: 105 checks across 7 suites, 3 full runs in a row; screenshots of
  all five renderers reviewed.
- learn.txt #67–#77.

## 1.0.0: Phase 5, polish (v1 complete) (2026-12-12)

All five phases of the v1 build order are done.

### Added
- **Keyboard shortcuts**: ← / → step, Shift+← / → move 10 steps, Space
  play/pause, Home / End first/last step. They never fire while typing in a
  field, inside the code editor, with Ctrl/Alt/Cmd held, or on widgets that use
  those keys themselves (menus, sliders, the resize divider). A keyboard button
  in the player lists them.
- **Jump to step**: the step number in the player is editable: type a number
  and press Enter (out-of-range values clamp; Escape cancels).
- **Light / dark theme** toggle in the top bar (dark stays the default). The
  choice is remembered and applied before the first paint, so there is no dark
  flash; the code editor has a matching light theme.
- **Export trace as JSON** (top bar, during replay): a versioned file
  `{format: "tracelab-trace", version: 1, exported_at, request, response}` with
  the exact request and every step.
- **Error states**: compile errors list every problem with a clickable `L12`
  link and mark every reported line red; runtime errors link their line; a trace
  that stops early shows a plain-language notice ("it reached the 5,000-step
  limit… Raise max steps under Input → Advanced"), without duplicating the
  time-limit error.
- **Editor header strip** ("main.cpp", read-only state, A− / A+) replaces the
  floating toolbar, which could cover code.
- **Browser end-to-end suite in the repo**: `frontend/e2e`, `npm run e2e`.
  89 checks across 6 suites (flow, sync, layout in both themes at 5 sizes,
  renderers, views, polish), with screenshots in `e2e/out/`.

### Fixed
- Escape in the step box committed the discarded number instead of
  cancelling.

### Verified
- Backend: 43 passed in Docker. Frontend: type check, lint, 35 unit tests.
- Browser: 89/89 e2e checks, runner exit code 0; screenshots of both themes
  reviewed.
- learn.txt #60–#66.

## 0.4.0: Phase 4, call stack and backtracking path views (2026-12-12)

### Added
- **Call stack view**: one card per live call, `fn(args)` with matrices
  summarised (`mat=[3×3]`), locals below and the current line. main is at the
  top and the running call at the bottom (accent border). A call **slides in
  from below**; a return **slides the card out** and its value **flies into
  the caller's card** ("↵ f returned 70"). Changed arguments and locals flash
  (`frame_update` included, e.g. a caller's by-reference `path`).
- **Line per frame in the editor**: every caller's paused line gets a marker
  (hover it: "waiting here for a call to return: f(day=2, …)"); the returned
  value lands on the caller's line ("next · got 70 from f"). **Hovering a card
  highlights its line; clicking scrolls the editor to it.**
- **Include filter and max depth** for the call stack in the Input panel
  ("only these functions", "max depth"). Hidden frames are counted in the
  header ("1 not shown"); a visible call waiting on a hidden one reads "in
  hidden call" instead of "running"; hidden calls' return values still show.
- **Backtracking path view**: chips `[a] → [b] → [c]`; a push slides in from
  the right, a pop flies the chip out in red, a replace swaps the chip in place
  (old value leaves, new value enters); out of scope is said, not shown as an
  empty path.
- Example **4-Queens** (backtracking with in-place undo, include filter) +
  acceptance tests.
- All animations honour the OS "reduce motion" setting.

### Changed (contract, additive)
- `BacktrackPathSnapshot.in_scope?: boolean`: optional and backward
  compatible. A path variable appearing or disappearing no longer produces
  push/pop events.

### Fixed
- The UI dropped the call stack's `include` / `max_depth` from loaded examples
  (it only stored on/off). Now stored, editable and sent; unit-tested for every
  example.

### Verified
- Backend: 43 passed in Docker (now running from D:), 42 in local mode.
- Frontend: type check, lint, 28 unit tests (views, store round-trip, analysis).
- Browser: 18 Phase 4 checks (cards, returns, editor markers via Monaco's
  decoration model, hover/click, path push/pop/replace, scope, include filter)
  plus Phase 3 (21), flow, sync and layout suites; no console errors;
  screenshots reviewed.
- learn.txt #53–#59.

## 0.3.0: Phase 3, all v1 structure renderers (2026-12-12)

Every v1 structure now has its own animated renderer, built in the spec's
order: DP2D, Stack, Queue, HashMap, HashSet, Array2D, String, DP1D.

### Added
- **DP2D**: grid with row/column headers; uncomputed cells (`-1`) show "—",
  computed cells are filled; each write draws **arrows from its input cells**
  (works for memoised recursion and tabulation); a memo **cache hit pulses
  green with "HIT"** (memo mode only; in tab mode reads show as dashed
  outlines).
- **DP1D**: like Array1D plus **dependency arcs** (e.g. from i-1, i-2) and a
  **base** tag on cells written without inputs (dp[0], dp[1]).
- **Stack**: vertical LIFO with a top marker; pushes slide down from above,
  pops slide up and out in red.
- **Queue**: horizontal FIFO with front/back markers; pushes slide in from the
  right, pops leave on the left in red; `deque`/`circular` flags are noted.
- **HashMap / HashSet**: key → value table (key only for sets); inserts fade
  in, value updates flash and show the old value, erases fade out red, lookups
  outline the found row or show a "not found" chip. `std::map`/`std::set` keep
  sorted order with a **sorted** tag; unordered containers keep a stable
  first-seen order, so rows don't jump on rehash.
- **Array2D**: grid with headers and overlays: **visited** dims visited cells,
  **window** draws a bracket over rows [l..r] (from `l/r`, `left/right`,
  `lo/hi` or `start/end`), **distance / parent / indegree** show a corner number
  from a same-shaped variable (`dist`, `parent`, `indeg`, …) in scope or in
  Watch. Missing data is reported, never invented.
- **String**: one cell per character with indices and the quote bracket
  (dropped with `chars_only`); writes flash, reads are outlined.
- `lib/analysis.ts`: a single pass per trace computing DP dependencies, base
  cells, stable stack/queue identities and map row order.
- Five new examples (in the UI menu and as backend acceptance tests): BFS grid
  (queue + overlays), sliding window (string + set), climbing stairs (DP1D),
  unique paths (DP2D tabulation), character counts (ordered map).
- Frontend unit tests (Vitest): 14 tests against real Docker traces checking
  dependency arrows for memo/1-D/2-D DP, base cells, identities, key order
  and overlays.

### Fixed
- **Tracer: any `std::string` failed inside the Docker sandbox** (Debian's gdb
  has no `gdb.LazyString`). Now covered by acceptance tests.
- **Local executor could hang forever on a timeout** (gdb kept the output pipe
  open). It now writes to files and kills the whole process tree; there's a
  test for it.

### Verified
- Backend: 40 passed in Docker; 13 local-mode tracer tests passed.
- Frontend: type check, lint and 14 unit tests pass; production build passes.
- Browser (headless Chrome, Docker backend): 21 renderer checks at the exact
  steps where each effect must appear, plus the earlier flow, sync and layout
  checks; no console errors. Every renderer was reviewed by screenshot.
- learn.txt #45–#52.

## 0.2.2: Code ↔ visualization sync, resizable code view (2026-12-12)

### Added
- **"◀ ran" and "next" markers in the editor.** The solid accent line is the
  line that caused what the visualization shows now; the outlined line is about
  to run. When they're the same line (loop parts) it reads "◀ ran · runs next".
- **"What just happened" strip** above the visualization:
  `Line 6 ran · arr[0]: 2 → 4 · Next: line 6 reads arr[1]`. It covers writes,
  variables, push/pop, map insert/erase, calls and returns, path changes,
  structures entering or leaving scope, and what the next line will read
  (including DP cache hits and map lookups).
- **Resizable code view**: drag the divider between code and visualization
  (or focus it and use ←/→, Shift for bigger steps; double-click resets). The
  width is remembered per browser.
- **Code text size** controls (A− / A+, 10–22 px), remembered per browser.
- The Input panel collapses automatically during replay (more room for code)
  and reopens on Edit.

### Changed
- While playing, the editor jumps to the next line instantly instead of
  smooth-scrolling, so the marker never trails the picture.
- `NEXT_DIST_DIR` sets Next's build folder, so test builds no longer collide
  with a running `npm run dev` (which caused the 0.2.1 icon.svg build error).

### Verified
- Stepping: the markers match the trace on 8/8 steps; while playing 6/6.
- The divider drag widened the code column 631 → 928 px and was remembered;
  text size 13 → 15 px; the player stays uncovered; no page errors; all 5
  window sizes pass the layout check.
- learn.txt #39–#44.

## 0.2.1: Layout fixes (2026-12-12)

### Fixed
- **The player bar was covered by the code editor** on shorter windows or with
  browser zoom (e.g. 1527×683), hiding Play, the step counter and the
  timeline. The code column now scrolls inside itself, and the player always
  stays on top (sticky at the bottom on phones).
- **Sideways scroll on phones during replay**: the top bar was too wide with
  Edit + Re-run showing. On small screens Edit is icon-only and the fixed
  "C++" selector is hidden.

### Changed
- Step 1 explains that each step is the program paused **before** the
  highlighted line runs; empty output now reads "nothing printed yet at this
  step".

### Verified
- Automated check at 1527×683, 1280×600, 1440×900, 1024×640 and 390×844:
  Prev / Play / Next / Timeline are on screen and not covered, with no
  horizontal scroll.
- learn.txt #35–#38.

## 0.2.0: Phase 2, minimal UI + Array1D (2026-12-12)

First version you can use in a browser. Per the build order this phase covers
the shell, the editor and input panel, the player, the Array1D renderer, and
current-line highlighting. Other structures show their real raw values until
their renderers land in Phase 3.

### Added
- **Next.js 14 app** (`/frontend`, App Router + TypeScript, Tailwind 3,
  shadcn-style components on Radix, Framer Motion, Zustand, Monaco). Dark theme,
  zinc base plus one violet accent, Inter + JetBrains Mono.
- **Layout**: top bar (examples, language, C++ standard, Run / Re-run, Edit),
  code zone (input panel + Monaco), visualization zone, and a bottom player.
- **Input panel** (collapsible): stdin; structure rows (type, hint variable,
  per-type flags: ordered / deque / circular / chars only / overlay / DP mode,
  primary star, remove); views (call stack, backtracking path with its
  variable); watch chips; Advanced (time / memory / max steps limits,
  expected output).
- **"detected: dp" heuristic**: empty hint fields are pre-filled from the
  backend's suggestions and tagged; the user can always override. Never
  applied over something typed.
- **Live validation**: type mismatches (e.g. dp_2d on a 1-D vector) appear
  under Structures while you type, before Run.
- **Player**: previous / play-pause / next, step counter with the line,
  timeline scrubber, speed (1 s to 0.1 s per step, default 0.5 s), and a
  truncated-trace badge.
- **Array1D renderer**: cells with index labels; on `structure_write` the cell
  flashes the accent and the new value settles in (300 ms), with an accent
  border kept for the step; reads get a dashed outline; long values are
  clipped with a tooltip showing old → new.
- **Editor**: the current line is highlighted (accent bar + tint) and
  auto-scrolled into view; the error line shows in red; the editor is
  read-only during replay.
- **Variables panel** (changed variables flash), **Output panel** (newly
  printed text highlighted, expected-output match/differs badge, read-only
  compile command), error banner for compile / runtime / validation errors.
- Text previews of the call stack and backtracking path (animated versions
  are Phase 4).
- Examples dropdown generated from `/examples` (`scripts/sync-examples.mjs`
  runs before dev/build, so the repo examples stay the single source).
- Backend: `POST /api/validate?syntax=false` for fast static checks and
  suggestions while typing (the request body contract is unchanged).
- Root npm workspace links `@tracelab/types` into the frontend.

### Verified
- `next build` (type check + lint) passes.
- Driven in headless Chrome against the Docker backend: Run, Next ×3 (cell
  flash on `arr[0]`), Play to the end, scrub the DP trace, the T6 mismatch
  error, and a 390 px phone viewport (no horizontal scroll). No console
  errors except the intended 422 for T6.

### Fixed (found while verifying the UI; see learn.txt #27–#34)
- Validation errors were hidden below the fold of the Input panel.
- 216 px of sideways scroll on phones (grid columns needed `min-width: 0`).
- Rainbow bracket colours in the editor (overridden in the theme).
- Play button stayed on "Pause" for one tick at the last step.

### Added (since 0.1.1)
- `learn.txt`: a log of every difficulty and error hit while building TraceLab
  (34 entries so far), each with symptom, cause, fix and lesson.

### Fixed (since 0.1.1)
- `/api/trace` returned 503 "[WinError 2]" when the server was started from a
  terminal opened before Docker was installed. The executor now finds
  `docker.exe` in Docker Desktop's install folders (or `TRACELAB_DOCKER`), and
  gives clear messages when Docker is missing, the engine is stopped, or the
  sandbox image isn't built.

## 0.1.1: Docker sandbox verified (2026-12-12)

The Docker sandbox now runs end to end. With `TRACELAB_EXECUTOR=docker`,
**34 tests pass**: T1–T7 inside real containers, plus new isolation tests.

### Added
- `tests/test_sandbox.py` and `examples/sandbox_escape.cpp`: a program that tries
  to escape. Results: it runs as uid 10001 (not root); writes to `/etc`, the tracer
  and the job inputs are blocked; network access is blocked; a fork bomb is capped
  below the 64-process limit; a 4 GB allocation under a 64 MB limit aborts cleanly.
- Verification table in `sandbox/README.md`.

### Fixed
- **A program that forks children which never exit hung the sandbox.** The
  children kept the output pipe open, so the driver waited forever and the
  request failed after 80 s as "sandbox unavailable". The untraced run now writes
  output to files and kills the program's whole process group.
- **Killed fork children starved the traced run** (`vfork: Resource temporarily
  unavailable`). They stayed as zombies counting toward the pid limit, because
  the container's PID 1 (the Python driver) doesn't reap them. Containers now
  start with `--init`, which reaps them.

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
  Verified with `TRACELAB_EXECUTOR=local`. *(Resolved in 0.1.1.)*
- Phase 2 (Next.js UI, Monaco, player, Array1D renderer) is next.
