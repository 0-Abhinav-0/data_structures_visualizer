/**
 * One pass over a whole trace to compute annotations the renderers need but a
 * single TraceStep cannot carry: DP dependency arrows, base cells, stable
 * identities for stack/queue items and a stable row order for unordered maps.
 *
 * Every TraceStep stays self-contained for its *state*; this only adds
 * history-derived decorations, computed once per trace (memoised by caller).
 */
import { StructureType, type StructureState, type TraceEvent, type TraceStep } from "@tracelab/types";

import { formatCell } from "./utils";

export type CellKey = string;
export const cellKey = (path: number[]): CellKey => path.join(",");
export const parseCellKey = (k: CellKey): number[] => k.split(",").map(Number);

/** DP "not computed yet" sentinel (documented in the README). */
export const isUnset = (v: unknown) => v === -1 || v === null || v === undefined;

export interface DepArrow {
  from: number[];
  to: number[];
}

export interface TraceAnalysis {
  /** step → structure → arrows into the cells written at that step */
  deps: Map<number, Map<string, DepArrow[]>>;
  /** structure → cell → first step it was written with no inputs (a base case) */
  base: Map<string, Map<CellKey, number>>;
  /** structure → per-step stable ids for stack/queue items (null when out of scope) */
  seqIds: Map<string, (string[] | null)[]>;
  /** structure → key (JSON) → first-seen rank, for a stable unordered map/set row order */
  keyOrder: Map<string, Map<string, number>>;
  /** structure → widest cell text in characters, for a stable grid layout */
  maxText: Map<string, number>;
  /** graph → directed? decided once, from its last in-scope snapshot */
  graphDirected: Map<string, boolean>;
  /** graph → most nodes ever, so the circle layout never jumps */
  graphNodes: Map<string, number>;
}

const DP_TYPES = new Set<string>([StructureType.DP_1D, StructureType.DP_2D]);
const SEQ_TYPES = new Set<string>([StructureType.STACK, StructureType.QUEUE]);
const KEYED_TYPES = new Set<string>([StructureType.HASH_MAP, StructureType.HASH_SET]);

const j = (v: unknown) => JSON.stringify(v);

function structureTypes(steps: TraceStep[]): Map<string, StructureState> {
  const out = new Map<string, StructureState>();
  for (const s of steps) {
    for (const [name, st] of Object.entries(s.structures)) if (!out.has(name)) out.set(name, st);
  }
  return out;
}

/** Ids kept across a change, following the same rules as the backend's push/pop diff. */
export function nextSeqIds(
  kind: "stack" | "queue" | "deque",
  prevVals: unknown[] | null,
  prevIds: string[] | null,
  vals: unknown[],
  fresh: () => string,
): string[] {
  if (!prevVals || !prevIds) return vals.map(fresh);
  const a = prevVals.map(j);
  const b = vals.map(j);
  const ids: (string | null)[] = new Array(b.length).fill(null);
  if (kind === "stack") {
    let k = 0;
    while (k < a.length && k < b.length && a[k] === b[k]) k++;
    for (let i = 0; i < k; i++) ids[i] = prevIds[i];
  } else if (kind === "queue") {
    for (let p = 0; p <= a.length; p++) {
      const rest = a.slice(p);
      if (rest.length <= b.length && rest.every((x, i) => x === b[i])) {
        for (let i = 0; i < rest.length; i++) ids[i] = prevIds[p + i];
        break;
      }
    }
  } else {
    // deque: keep the longest common contiguous block
    let best = { len: 0, ia: 0, ib: 0 };
    for (let ia = 0; ia < a.length; ia++) {
      for (let ib = 0; ib < b.length; ib++) {
        let len = 0;
        while (ia + len < a.length && ib + len < b.length && a[ia + len] === b[ib + len]) len++;
        if (len > best.len) best = { len, ia, ib };
      }
    }
    for (let i = 0; i < best.len; i++) ids[best.ib + i] = prevIds[best.ia + i];
  }
  return ids.map((id) => id ?? fresh());
}

function measure(v: unknown): number {
  if (Array.isArray(v)) {
    let m = 0;
    for (const x of v) m = Math.max(m, measure(x));
    return m;
  }
  return formatCell(v).length;
}

export function analyzeTrace(steps: TraceStep[]): TraceAnalysis {
  const deps = new Map<number, Map<string, DepArrow[]>>();
  const base = new Map<string, Map<CellKey, number>>();
  const seqIds = new Map<string, (string[] | null)[]>();
  const keyOrder = new Map<string, Map<string, number>>();
  const maxText = new Map<string, number>();
  const types = structureTypes(steps);

  // ---- DP dependencies ---------------------------------------------------
  // Each frame accumulates the dp cells it read, plus the "result cell" of
  // every child call that returned to it. The next write by that frame
  // depends on exactly those cells. Works for memoised recursion (inputs
  // arrive as child results) and for tabulation (inputs are direct reads).
  const dpNames = [...types].filter(([, st]) => DP_TYPES.has(st.type)).map(([n]) => n);
  if (dpNames.length) {
    const stack: number[] = [0]; // main is frame 0
    const acc = new Map<number, Map<string, Set<CellKey>>>();
    const result = new Map<number, Map<string, CellKey>>();
    const accOf = (f: number, n: string) => {
      let m = acc.get(f);
      if (!m) acc.set(f, (m = new Map()));
      let set = m.get(n);
      if (!set) m.set(n, (set = new Set()));
      return set;
    };
    const setResult = (f: number, n: string, k: CellKey) => {
      let m = result.get(f);
      if (!m) result.set(f, (m = new Map()));
      m.set(n, k);
    };
    const dpSet = new Set(dpNames);

    steps.forEach((step, s) => {
      const events = step.events as TraceEvent[];
      // 1. writes: caused by the previous line, in the frame active before this step's frame changes
      const writer = stack[stack.length - 1];
      for (const e of events) {
        if (e.kind !== "structure_write" || !dpSet.has(e.name) || Array.isArray(e.new)) continue;
        const key = cellKey(e.path);
        const inputs = accOf(writer, e.name);
        inputs.delete(key);
        const arrows = [...inputs].map((k) => ({ from: parseCellKey(k), to: e.path }));
        if (arrows.length) {
          let perStep = deps.get(s);
          if (!perStep) deps.set(s, (perStep = new Map()));
          perStep.set(e.name, [...(perStep.get(e.name) ?? []), ...arrows]);
        } else if (!isUnset(e.new)) {
          let b = base.get(e.name);
          if (!b) base.set(e.name, (b = new Map()));
          if (!b.has(key)) b.set(key, s);
        }
        inputs.clear();
        setResult(writer, e.name, key);
      }
      // 2. frame changes: a returning child hands its result cell to its caller
      for (const e of events) {
        if (e.kind === "frame_pop") {
          const idx = stack.lastIndexOf(e.frame_id);
          if (idx <= 0) continue;
          for (let i = stack.length - 1; i >= idx; i--) {
            const child = stack[i];
            const parent = stack[i - 1];
            for (const [n, k] of result.get(child) ?? []) accOf(parent, n).add(k);
            acc.delete(child);
            result.delete(child);
          }
          stack.length = idx;
        } else if (e.kind === "frame_push") {
          stack.push(e.frame.frame_id);
        }
      }
      // 3. reads: made by the line about to run, in the now-active frame
      const reader = stack[stack.length - 1];
      for (const e of events) {
        if (e.kind !== "structure_read" || !dpSet.has(e.name)) continue;
        const key = cellKey(e.path);
        accOf(reader, e.name).add(key);
        if (e.hit) setResult(reader, e.name, key); // a memo hit is this call's answer
      }
    });
  }

  // ---- stable ids, key order, widest text -------------------------------
  let counter = 0;
  const fresh = () => `i${counter++}`;
  for (const [name, first] of types) {
    const isSeq = SEQ_TYPES.has(first.type);
    const isKeyed = KEYED_TYPES.has(first.type);
    const seqKind: "stack" | "queue" | "deque" =
      first.type === StructureType.STACK ? "stack" : first.flags?.deque ? "deque" : "queue";
    const ids: (string[] | null)[] = [];
    const order = new Map<string, number>();
    let prevVals: unknown[] | null = null;
    let prevIds: string[] | null = null;
    let widest = 1;
    let prevInScope = false;

    steps.forEach((step) => {
      const st = step.structures[name];
      const inScope = Boolean(st?.in_scope && st.value !== null && st.value !== undefined);
      if (isSeq) {
        if (inScope && Array.isArray(st.value)) {
          const next = nextSeqIds(seqKind, prevVals, prevIds, st.value, fresh);
          ids.push(next);
          prevVals = st.value;
          prevIds = next;
        } else {
          ids.push(null);
          prevVals = prevIds = null;
        }
      }
      if (isKeyed && inScope && Array.isArray(st.value)) {
        for (const item of st.value) {
          const k = j(first.type === StructureType.HASH_MAP && Array.isArray(item) ? item[0] : item);
          if (!order.has(k)) order.set(k, order.size);
        }
      }
      if (inScope) {
        const writes = (step.events as TraceEvent[]).filter((e) => e.kind === "structure_write" && e.name === name);
        if (!prevInScope) widest = Math.max(widest, measure(st.value));
        else for (const w of writes) if (w.kind === "structure_write") widest = Math.max(widest, measure(w.new));
      }
      prevInScope = inScope;
    });
    if (isSeq) seqIds.set(name, ids);
    if (isKeyed) keyOrder.set(name, order);
    maxText.set(name, widest);
  }

  const graphDirected = new Map<string, boolean>();
  const graphNodes = new Map<string, number>();
  for (const [name, first] of types) {
    if (first.type !== StructureType.GRAPH) continue;
    let max = 0;
    for (const step of steps) {
      const st = step.structures[name];
      if (!st?.in_scope || !st.value) continue;
      const g = st.value as { nodes: unknown[]; directed: boolean };
      max = Math.max(max, g.nodes.length);
      graphDirected.set(name, g.directed);
    }
    graphNodes.set(name, max);
  }

  return { deps, base, seqIds, keyOrder, maxText, graphDirected, graphNodes };
}

// ---------------------------------------------------------------------------
// Array2D overlays
// ---------------------------------------------------------------------------
export type OverlayKind = "visited" | "window" | "distance" | "parent" | "indegree";

export interface OverlayResolution {
  kind: OverlayKind;
  /** Where the overlay data comes from ("self" or a variable name). */
  source?: string;
  /** visited: per-cell flags; distance/parent/indegree: per-cell corner values. */
  grid?: unknown[][];
  /** window: inclusive row range. */
  window?: [number, number];
  /** Shown when the data could not be found (never faked). */
  note?: string;
}

const COMPANIONS: Record<Exclude<OverlayKind, "window">, string[]> = {
  visited: ["vis", "visited", "seen", "used"],
  distance: ["dist", "distance", "d"],
  parent: ["parent", "par", "p"],
  indegree: ["indeg", "indegree", "in_degree", "inDegree"],
};
const WINDOW_PAIRS: [string, string][] = [
  ["l", "r"],
  ["left", "right"],
  ["lo", "hi"],
  ["start", "end"],
];

const isBoolish = (v: unknown) => v === true || v === false || v === 0 || v === 1;

function sameShape(a: unknown, rows: unknown[][]): a is unknown[][] {
  return (
    Array.isArray(a) &&
    a.length === rows.length &&
    a.every((r, i) => Array.isArray(r) && r.length === rows[i].length)
  );
}

/**
 * Resolve an Array2D overlay from the structure itself or a conventionally
 * named variable visible at this step (locals + Watch). Missing data yields a
 * `note`, never invented values.
 */
export function resolveOverlay(
  kind: OverlayKind,
  name: string,
  rows: unknown[][],
  locals: Record<string, unknown>,
): OverlayResolution {
  if (kind === "window") {
    for (const [l, r] of WINDOW_PAIRS) {
      const lv = locals[l];
      const rv = locals[r];
      if (typeof lv === "number" && typeof rv === "number") {
        return { kind, source: `${l}, ${r}`, window: [Math.min(lv, rv), Math.max(lv, rv)] };
      }
    }
    return { kind, note: "window: no l/r (left/right, lo/hi, start/end) variables in scope" };
  }
  const names = COMPANIONS[kind];
  if (kind === "visited" && names.includes(name) && rows.every((r) => r.every(isBoolish))) {
    return { kind, source: "self", grid: rows };
  }
  for (const n of names) {
    if (n === name) continue;
    const v = locals[n];
    if (sameShape(v, rows)) return { kind, source: n, grid: v };
  }
  if (kind === "visited" && rows.every((r) => r.every(isBoolish))) {
    return { kind, source: "self", grid: rows };
  }
  if (names.includes(name)) {
    return { kind, source: "self", note: `${kind}: ${name} is itself the ${kind} grid` };
  }
  return { kind, note: `${kind}: add a same-shaped variable named ${names.slice(0, 2).join(" or ")} to Watch` };
}
