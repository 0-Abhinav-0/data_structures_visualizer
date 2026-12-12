/**
 * TraceLab — locked wire contract.
 *
 * This file is the single source of truth for the trace schema. The backend
 * mirrors it in backend/app/schema.py, and backend/tests/test_contract.py
 * fails if the enum values drift apart. Change both together, never one.
 */

// ---------- STRUCTURES (the data being manipulated) ----------
export enum StructureType {
  // v1
  ARRAY_1D = "array_1d",
  ARRAY_2D = "array_2d", // also: matrix, grid, intervals (n×2)
  STRING = "string",
  DP_1D = "dp_1d",
  DP_2D = "dp_2d",
  STACK = "stack",
  QUEUE = "queue",
  HASH_MAP = "hash_map",
  HASH_SET = "hash_set",
  // v2
  LINKED_LIST = "linked_list",
  HEAP = "heap",
  TREE_BINARY = "tree_binary",
  GRAPH = "graph",
  RECURSION_TREE = "recursion_tree",
  UNION_FIND = "union_find",
  TRIE = "trie",
  BITMASK = "bitmask",
  // v3 (stub only — hidden in UI)
  SEGMENT_TREE = "segment_tree",
}

/** Structure types of the v1 build. */
export const V1_STRUCTURE_TYPES: readonly StructureType[] = [
  StructureType.ARRAY_1D,
  StructureType.ARRAY_2D,
  StructureType.STRING,
  StructureType.DP_1D,
  StructureType.DP_2D,
  StructureType.STACK,
  StructureType.QUEUE,
  StructureType.HASH_MAP,
  StructureType.HASH_SET,
] as const;

/** v2 types enabled in 2.0.0 (approved by the project owner). */
export const V2_STRUCTURE_TYPES: readonly StructureType[] = [
  StructureType.LINKED_LIST,
  StructureType.TREE_BINARY,
  StructureType.GRAPH,
  StructureType.HEAP,
  StructureType.RECURSION_TREE,
] as const;

/** Everything the tracer and UI support. Other types are rejected by /api/validate. */
export const SUPPORTED_STRUCTURE_TYPES: readonly StructureType[] = [...V1_STRUCTURE_TYPES, ...V2_STRUCTURE_TYPES];

// ---------- v2 structure values (StructureState.value) ----------
/** Node ids are memory addresses ("0x55..."), stable while the node lives. */
export interface LinkedListValue {
  nodes: { id: string; val: unknown; next: string | null; prev?: string | null }[];
  /** the hinted variable (outermost frame), e.g. main's `head` */
  anchor: string | null;
  /** pointer variables of the running call (curr, prev, nxt…) → node id or null */
  pointers: Record<string, string | null>;
  frame_fn: string;
  doubly: boolean;
  cycle: boolean;
  truncated: boolean;
}

export interface BinaryTreeValue {
  nodes: { id: string; val: unknown; left: string | null; right: string | null }[];
  anchor: string | null;
  pointers: Record<string, string | null>;
  frame_fn: string;
  truncated: boolean;
}

export interface GraphValue {
  /** node ids 0..n-1 (adjacency list / matrix) or map keys */
  nodes: (number | string)[];
  edges: { u: number | string; v: number | string; w?: unknown }[];
  directed: boolean;
  format: "list" | "matrix" | "map";
}

export interface HeapValue {
  /** array order of the underlying container (index 0 = top) */
  items: unknown[];
  order: "max" | "min";
}

export interface RecursionTreeValue {
  fn: string;
  nodes: {
    id: number; // frame_id
    parent: number | null;
    args: Record<string, unknown>;
    state: "running" | "waiting" | "done";
    ret?: unknown;
  }[];
  truncated: boolean;
}

// ---------- VIEWS (runtime state panels, NOT user variables) ----------
export enum ViewType {
  CALL_STACK = "call_stack", // live recursion frames
  BACKTRACK_PATH = "backtrack_path", // push/pop/restore path
}

// ---------- FLAGS (avoid enum explosion) ----------
export type Overlay = "visited" | "window" | "distance" | "parent" | "indegree";

export interface StructureHint {
  type: StructureType;
  hint_variable: string; // variable name in source
  primary?: boolean; // big panel vs secondary panel
  ordered?: boolean; // hash_map/hash_set → std::map/std::set
  deque?: boolean; // queue → deque
  circular?: boolean; // queue → circular buffer
  doubly?: boolean; // linked_list → prev pointers
  chars_only?: boolean; // string → char[] semantics
  overlay?: Overlay;
  mode?: "memo" | "tab"; // dp → top-down vs bottom-up
}

export interface ViewHint {
  type: ViewType;
  hint_variable?: string; // required for BACKTRACK_PATH
  include?: string[]; // CALL_STACK: filter fn names
  max_depth?: number; // CALL_STACK: truncate (default 20)
}

// ---------- REQUEST ----------
export interface TraceLimits {
  time_ms: number; // CPU/wall limit for the program itself (default 2000)
  memory_mb: number; // default 256
  max_steps: number; // default 5000
}

export interface TraceRequest {
  language: "cpp";
  std: "c++17" | "c++20";
  source: string;
  stdin: string;
  structures: StructureHint[]; // list, not single — multi-structure problems
  views: ViewHint[];
  watch: string[]; // extra variables to snapshot
  limits: TraceLimits;
}

// ---------- STRUCTURE STATE (one per hinted structure, per step) ----------
/**
 * Normalised value of a hinted structure at one step.
 *
 * `value` shape by type:
 *   array_1d / dp_1d      → any[]
 *   array_2d / dp_2d      → any[][]
 *   string                → string
 *   stack                 → any[]          (bottom → top; top is last)
 *   queue                 → any[]          (front → back)
 *   hash_map              → [key, value][]  (std::map: sorted by key)
 *   hash_set              → any[]
 *   linked_list           → LinkedListValue
 *   tree_binary           → BinaryTreeValue
 *   graph                 → GraphValue
 *   heap                  → HeapValue
 *   recursion_tree        → RecursionTreeValue (hint_variable = function name)
 *
 * `in_scope: false` means the variable is not visible at this step; the UI
 * must show "not found in scope at this step" and never fake data.
 */
export interface StructureState {
  type: StructureType;
  name: string;
  in_scope: boolean;
  value: unknown;
  /** Set when the variable exists but its runtime shape does not match `type`. */
  error?: string;
  /** Present when large containers were clipped for transport. */
  truncated?: boolean;
  /** Real (unclipped) length of the outer dimension. */
  length?: number;
  /** Echo of the hint flags so a step renders without the request. */
  flags?: Omit<StructureHint, "type" | "hint_variable">;
}

// ---------- TRACE EVENTS (the wire format) ----------
export interface CallFrame {
  frame_id: number; // unique per invocation, not per fn
  fn_name: string;
  args: Record<string, unknown>;
  locals: Record<string, unknown>;
  line: number;
}

export interface CallStackSnapshot {
  frames: CallFrame[]; // outermost (main) first, innermost last
  depth: number; // real depth, even if frames were truncated by max_depth
}

export interface BacktrackPathSnapshot {
  path: unknown[];
  depth: number;
  last_action: "push" | "pop" | "replace" | "none";
  changed_index?: number;
  /**
   * Added in 0.4.0 (optional, backward compatible): false when the path
   * variable is not visible at this step, so the UI never shows a missing
   * variable as an empty path.
   */
  in_scope?: boolean;
}

export type TraceEvent =
  | { kind: "var_write"; name: string; old: unknown; new: unknown }
  | { kind: "structure_write"; name: string; path: number[]; old: unknown; new: unknown }
  | { kind: "structure_read"; name: string; path: number[]; hit: boolean }
  | { kind: "stack_push" | "stack_pop"; name: string; value: unknown }
  | { kind: "queue_push" | "queue_pop"; name: string; value: unknown }
  | { kind: "map_insert" | "map_erase"; name: string; key: unknown; value?: unknown }
  | { kind: "map_lookup"; name: string; key: unknown; found: boolean }
  | { kind: "frame_push"; frame: CallFrame }
  | { kind: "frame_pop"; frame_id: number; return_value: unknown }
  | { kind: "frame_update"; frame_id: number; locals: Record<string, unknown> }
  | { kind: "path_push" | "path_pop"; value: unknown }
  | { kind: "path_replace"; index: number; old: unknown; new: unknown }
  | { kind: "return_value"; value: unknown };

export type TraceEventKind = TraceEvent["kind"];

/**
 * One step = the program is paused BEFORE executing `line`.
 * Write/push/pop/frame events describe what changed since the previous step
 * (i.e. the effect of the previous line). Read/lookup events describe what
 * `line` is about to read, evaluated before it runs.
 * Every step is self-contained: render step N without replaying 0..N-1.
 */
export interface TraceStep {
  step: number;
  line: number; // currently executing line
  file: "main.cpp";
  stdout_so_far: string;
  stderr_so_far: string;
  locals: Record<string, unknown>; // active frame locals + watched vars
  structures: Record<string, StructureState>; // keyed by hint_variable
  views: {
    call_stack?: CallStackSnapshot;
    backtrack_path?: BacktrackPathSnapshot;
  };
  events: TraceEvent[];
}

// ---------- RESPONSES ----------
export interface TraceError {
  phase: "compile" | "run" | "trace" | "validate";
  message: string;
  line?: number;
}

export interface TraceResponse {
  trace_id: string;
  steps: TraceStep[];
  truncated: boolean;
  truncation_reason?: "max_steps" | "timeout" | "trace_budget";
  error?: TraceError;
  /** Exactly what ran, shown read-only in the UI. */
  command: string;
  /** Full stdout of an untraced run of the program (null if it timed out / crashed early). */
  program_stdout?: string | null;
  exit_code?: number | null;
}

export interface ValidateRequest {
  source: string;
  structures?: StructureHint[];
  views?: ViewHint[];
}

export interface ValidateIssue {
  line: number | null;
  message: string;
}

export interface ValidateResponse {
  ok: boolean;
  errors: ValidateIssue[];
  warnings: ValidateIssue[];
  /** Heuristic name matches for empty hint fields: e.g. { dp_2d: "dp" }. Never applied automatically. */
  suggestions: Record<string, string>;
}
