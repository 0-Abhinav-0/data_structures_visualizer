/**
 * Pure models for the runtime views (Phase 4): call stack and backtracking
 * path. Everything is derived from the current step (+ the previous step for
 * "what was there a moment ago"), so the views stay correct when scrubbing.
 */
import type { CallFrame, TraceEvent, TraceStep } from "@tracelab/types";

/** Short, structure-aware value text for cards and chips: [3×4] instead of a whole matrix. */
export function shortValue(v: unknown, max = 18): string {
  if (Array.isArray(v)) {
    if (v.length > 0 && v.every((r) => Array.isArray(r))) {
      const cols = Math.max(...v.map((r) => (r as unknown[]).length));
      return `[${v.length}×${cols}]`;
    }
    const s = JSON.stringify(v);
    return s.length <= max ? s : `[${v.length}]`;
  }
  if (v !== null && typeof v === "object") return "{…}";
  const s = typeof v === "string" ? JSON.stringify(v) : String(v);
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

export function signature(frame: CallFrame): string {
  const args = Object.entries(frame.args).map(([k, v]) => `${k}=${shortValue(v)}`);
  return `${frame.fn_name}(${args.join(", ")})`;
}

// ---------------------------------------------------------------------------
// Call stack
// ---------------------------------------------------------------------------
export interface FrameCard {
  frame: CallFrame;
  /** innermost *visible* frame (top of the shown stack, accent border) */
  isTop: boolean;
  /**
   * actually executing. False for the top card when the executing call is
   * hidden by the include filter / max depth (it is waiting on that call).
   */
  running: boolean;
  /** pushed at this step → slides in */
  isNew: boolean;
  /** locals/args that changed at this step → flash */
  changed: Set<string>;
}

export interface PoppedFrame {
  frameId: number;
  fnName: string;
  returnValue: unknown;
  hasReturn: boolean;
  /** the frame had a card a moment ago (not hidden by include / max depth) */
  wasVisible: boolean;
  frame?: CallFrame;
}

export interface CallStackModel {
  cards: FrameCard[]; // outermost first; the last card is the top of the stack
  depth: number;
  /** frames not shown (include filter or max_depth) */
  hidden: number;
  popped: PoppedFrame[];
}

const hasValue = (v: unknown) => v !== null && v !== undefined;

export function buildCallStackModel(
  step: TraceStep,
  prev: TraceStep | undefined,
  frameNames: Map<number, string>,
): CallStackModel | null {
  const cs = step.views.call_stack;
  if (!cs) return null;
  const events = step.events as TraceEvent[];
  const pushed = new Set(events.filter((e) => e.kind === "frame_push").map((e) => (e as Extract<TraceEvent, { kind: "frame_push" }>).frame.frame_id));
  const prevFrames = new Map((prev?.views.call_stack?.frames ?? []).map((f) => [f.frame_id, f]));

  const updates = new Map<number, Record<string, unknown>>();
  for (const e of events) if (e.kind === "frame_update") updates.set(e.frame_id, e.locals);
  const varWrites = new Set(events.filter((e) => e.kind === "var_write").map((e) => (e as { name: string }).name));

  const cards: FrameCard[] = cs.frames.map((frame, i) => {
    const isTop = i === cs.frames.length - 1;
    const changed = new Set<string>();
    const upd = updates.get(frame.frame_id);
    const before = prevFrames.get(frame.frame_id);
    if (upd && before) {
      const old = { ...before.args, ...before.locals };
      for (const [k, v] of Object.entries(upd)) if (JSON.stringify(old[k]) !== JSON.stringify(v)) changed.add(k);
    }
    // The executing frame is paused on the step's own line. Frames cut by
    // max_depth are outer ones, so the top card still runs; a top card on
    // another line is waiting on a hidden callee (e.g. safe() filtered out).
    const running = isTop && frame.line === step.line;
    if (running && !pushed.has(frame.frame_id)) for (const n of varWrites) changed.add(n);
    return { frame, isTop, running, isNew: pushed.has(frame.frame_id), changed };
  });

  const popped: PoppedFrame[] = events
    .filter((e): e is Extract<TraceEvent, { kind: "frame_pop" }> => e.kind === "frame_pop")
    .map((e) => {
      const f = prevFrames.get(e.frame_id);
      return {
        frameId: e.frame_id,
        fnName: f?.fn_name ?? frameNames.get(e.frame_id) ?? "call",
        returnValue: e.return_value,
        hasReturn: hasValue(e.return_value),
        wasVisible: Boolean(f),
        frame: f,
      };
    });

  return { cards, depth: cs.depth, hidden: Math.max(0, cs.depth - cs.frames.length), popped };
}

/** Lines where callers are paused, waiting for a call to return (for the editor). */
export function waitingLines(step: TraceStep): Map<number, string[]> {
  const out = new Map<number, string[]>();
  const frames = step.views.call_stack?.frames ?? [];
  frames.slice(0, -1).forEach((f) => {
    out.set(f.line, [...(out.get(f.line) ?? []), signature(f)]);
  });
  return out;
}

/** frame_id → function name, from every call the trace has seen. */
export function collectFrameNames(steps: TraceStep[]): Map<number, string> {
  const names = new Map<number, string>([[0, "main"]]);
  for (const s of steps) {
    for (const f of s.views.call_stack?.frames ?? []) names.set(f.frame_id, f.fn_name);
    for (const e of s.events) if (e.kind === "frame_push") names.set(e.frame.frame_id, e.frame.fn_name);
  }
  return names;
}

// ---------------------------------------------------------------------------
// Backtracking path
// ---------------------------------------------------------------------------
export interface PathChip {
  value: unknown;
  index: number;
  /** pushed at this step → slides in */
  isNew: boolean;
  /** replaced at this step: the previous value */
  replaced?: { old: unknown };
}

export interface PathModel {
  inScope: boolean;
  chips: PathChip[];
  /** values popped at this step, last element first (they fly out in red) */
  popped: unknown[];
  lastAction: "push" | "pop" | "replace" | "none";
  depth: number;
}

export function buildPathModel(step: TraceStep): PathModel | null {
  const bt = step.views.backtrack_path;
  if (!bt) return null;
  const events = step.events as TraceEvent[];
  const pushes = events.filter((e) => e.kind === "path_push").length;
  const popped = events.filter((e) => e.kind === "path_pop").map((e) => (e as { value: unknown }).value);
  const replaced = new Map<number, unknown>();
  for (const e of events) if (e.kind === "path_replace") replaced.set(e.index, e.old);
  const n = bt.path.length;
  const chips: PathChip[] = bt.path.map((value, index) => ({
    value,
    index,
    isNew: index >= n - pushes,
    replaced: replaced.has(index) ? { old: replaced.get(index) } : undefined,
  }));
  return {
    inScope: bt.in_scope !== false,
    chips,
    popped,
    lastAction: bt.last_action,
    depth: bt.depth,
  };
}

/** The return value handed back at this step (for the "returned …" tag on the caller's line). */
export function returnAtStep(step: TraceStep, frameNames: Map<number, string>, prev?: TraceStep): { fn: string; value: unknown } | null {
  const pops = (step.events as TraceEvent[]).filter((e): e is Extract<TraceEvent, { kind: "frame_pop" }> => e.kind === "frame_pop");
  // the frame that returned into the current top is the last pop of the step
  const last = pops[pops.length - 1];
  if (!last || !hasValue(last.return_value)) return null;
  const fn = prev?.views.call_stack?.frames.find((f) => f.frame_id === last.frame_id)?.fn_name ?? frameNames.get(last.frame_id) ?? "call";
  return { fn, value: last.return_value };
}
