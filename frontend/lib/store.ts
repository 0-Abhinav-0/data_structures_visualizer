"use client";

import {
  StructureType,
  ViewType,
  type StructureHint,
  type TraceError,
  type TraceLimits,
  type TraceRequest,
  type TraceResponse,
  type ValidateIssue,
  type ViewHint,
} from "@tracelab/types";
import { create } from "zustand";

import { postTrace } from "./api";
import { EXAMPLES, type Example } from "./examples.generated";
import { uid } from "./utils";

export interface StructureRow extends StructureHint {
  id: string;
  /** Name pre-filled by the heuristic; the "detected:" tag shows while the field still equals it. */
  detected?: string;
}

export type RunStatus = "idle" | "running" | "ready" | "failed";

const DEFAULT_MAX_DEPTH = 20;
const DEFAULT_LIMITS: TraceLimits = { time_ms: 2000, memory_mb: 256, max_steps: 5000 };

interface State {
  // ---- request being edited ----
  exampleId: string | null;
  source: string;
  stdin: string;
  std: "c++17" | "c++20";
  structures: StructureRow[];
  callStack: boolean;
  /** CALL_STACK include filter (function names); empty = all */
  callStackInclude: string[];
  /** CALL_STACK max_depth (innermost frames kept) */
  callStackMaxDepth: number;
  backtrack: boolean;
  backtrackVar: string;
  watch: string[];
  limits: TraceLimits;
  expectedOutput: string;
  suggestions: Record<string, string>;
  staticErrors: ValidateIssue[];

  // ---- trace + playback ----
  status: RunStatus;
  trace: TraceResponse | null;
  error: TraceError | null;
  step: number;
  playing: boolean;
  speedMs: number;
  /** line highlighted from outside the editor (e.g. hovering a call stack card) */
  hoverLine: number | null;
  /** ask the editor to scroll to a line; nonce makes repeated requests fire */
  focusLine: { line: number; nonce: number } | null;

  // ---- actions ----
  setHoverLine: (line: number | null) => void;
  requestFocusLine: (line: number) => void;
  loadExample: (ex: Example) => void;
  setSource: (s: string) => void;
  setStdin: (s: string) => void;
  setStd: (s: "c++17" | "c++20") => void;
  addStructure: (type: StructureType) => void;
  updateStructure: (id: string, patch: Partial<StructureRow>) => void;
  removeStructure: (id: string) => void;
  setPrimary: (id: string) => void;
  setCallStack: (on: boolean) => void;
  addCallStackInclude: (name: string) => void;
  removeCallStackInclude: (name: string) => void;
  setCallStackMaxDepth: (n: number) => void;
  setBacktrack: (on: boolean) => void;
  setBacktrackVar: (name: string) => void;
  addWatch: (name: string) => void;
  removeWatch: (name: string) => void;
  setLimits: (patch: Partial<TraceLimits>) => void;
  setExpectedOutput: (s: string) => void;
  applyValidation: (suggestions: Record<string, string>, errors: ValidateIssue[]) => void;
  buildRequest: () => TraceRequest;
  run: () => Promise<void>;
  edit: () => void;
  setStep: (n: number) => void;
  next: () => void;
  prev: () => void;
  setPlaying: (on: boolean) => void;
}

function rowsFrom(hints: StructureHint[]): StructureRow[] {
  return hints.map((h) => ({ ...h, id: uid() }));
}

function fromExample(ex: Example) {
  const cs = ex.views.find((v) => v.type === ViewType.CALL_STACK);
  const bt = ex.views.find((v) => v.type === ViewType.BACKTRACK_PATH);
  return {
    exampleId: ex.id,
    source: ex.source,
    stdin: ex.stdin,
    std: ex.std,
    structures: rowsFrom(ex.structures),
    callStack: Boolean(cs),
    callStackInclude: [...(cs?.include ?? [])],
    callStackMaxDepth: cs?.max_depth ?? DEFAULT_MAX_DEPTH,
    backtrack: Boolean(bt),
    backtrackVar: bt?.hint_variable ?? "",
    watch: [...ex.watch],
    limits: ex.limits ?? DEFAULT_LIMITS,
  };
}

let inflight: AbortController | null = null;

const initial = EXAMPLES.find((e) => e.id === "t1_array") ?? EXAMPLES[0];

export const useTraceLab = create<State>((set, get) => ({
  ...fromExample(initial),
  expectedOutput: "",
  suggestions: {},
  staticErrors: [],
  status: "idle",
  trace: null,
  error: null,
  step: 0,
  playing: false,
  speedMs: 500,
  hoverLine: null,
  focusLine: null,

  setHoverLine: (hoverLine) => set({ hoverLine }),
  requestFocusLine: (line) => set((s) => ({ focusLine: { line, nonce: (s.focusLine?.nonce ?? 0) + 1 } })),

  loadExample: (ex) => {
    inflight?.abort();
    set({ ...fromExample(ex), expectedOutput: "", status: "idle", trace: null, error: null, step: 0, playing: false });
  },
  setSource: (source) => set({ source, exampleId: null }),
  setStdin: (stdin) => set({ stdin }),
  setStd: (std) => set({ std }),

  addStructure: (type) => {
    const guess = get().suggestions[type];
    const taken = new Set(get().structures.map((s) => s.hint_variable));
    const name = guess && !taken.has(guess) ? guess : "";
    set((s) => ({
      structures: [...s.structures, { id: uid(), type, hint_variable: name, detected: name || undefined }],
    }));
  },
  updateStructure: (id, patch) =>
    set((s) => ({ structures: s.structures.map((r) => (r.id === id ? { ...r, ...patch } : r)) })),
  removeStructure: (id) => set((s) => ({ structures: s.structures.filter((r) => r.id !== id) })),
  setPrimary: (id) =>
    set((s) => ({ structures: s.structures.map((r) => ({ ...r, primary: r.id === id ? true : undefined })) })),

  setCallStack: (callStack) => set({ callStack }),
  addCallStackInclude: (name) => {
    const n = name.trim();
    if (!n || !/^[A-Za-z_]\w*$/.test(n) || get().callStackInclude.includes(n)) return;
    set((s) => ({ callStackInclude: [...s.callStackInclude, n] }));
  },
  removeCallStackInclude: (name) => set((s) => ({ callStackInclude: s.callStackInclude.filter((x) => x !== name) })),
  setCallStackMaxDepth: (n) => set({ callStackMaxDepth: Math.max(1, Math.min(200, Math.round(n) || DEFAULT_MAX_DEPTH)) }),
  setBacktrack: (backtrack) => set({ backtrack }),
  setBacktrackVar: (backtrackVar) => set({ backtrackVar }),
  addWatch: (name) => {
    const n = name.trim();
    if (!n || get().watch.includes(n)) return;
    set((s) => ({ watch: [...s.watch, n] }));
  },
  removeWatch: (name) => set((s) => ({ watch: s.watch.filter((w) => w !== name) })),
  setLimits: (patch) => set((s) => ({ limits: { ...s.limits, ...patch } })),
  setExpectedOutput: (expectedOutput) => set({ expectedOutput }),

  applyValidation: (suggestions, staticErrors) =>
    set((s) => {
      const taken = new Set(s.structures.map((r) => r.hint_variable).filter(Boolean));
      // pre-fill empty hint fields; never overwrite something the user typed
      const structures = s.structures.map((r) => {
        if (r.hint_variable) return r;
        const guess = suggestions[r.type];
        if (!guess || taken.has(guess)) return r;
        taken.add(guess);
        return { ...r, hint_variable: guess, detected: guess };
      });
      return { suggestions, staticErrors, structures };
    }),

  buildRequest: () => {
    const s = get();
    const hasPrimary = s.structures.some((r) => r.primary);
    const structures: StructureHint[] = s.structures.map((r, i) => ({
      type: r.type,
      hint_variable: r.hint_variable.trim(),
      primary: r.primary || (!hasPrimary && i === 0) || undefined,
      ordered: r.ordered,
      deque: r.deque,
      circular: r.circular,
      doubly: r.doubly,
      chars_only: r.chars_only,
      overlay: r.overlay,
      mode: r.mode,
    }));
    const views: ViewHint[] = [];
    if (s.callStack) {
      views.push({
        type: ViewType.CALL_STACK,
        include: s.callStackInclude.length ? s.callStackInclude : undefined,
        max_depth: s.callStackMaxDepth,
      });
    }
    if (s.backtrack) views.push({ type: ViewType.BACKTRACK_PATH, hint_variable: s.backtrackVar.trim() });
    return {
      language: "cpp",
      std: s.std,
      source: s.source,
      stdin: s.stdin,
      structures,
      views,
      watch: s.watch,
      limits: s.limits,
    };
  },

  run: async () => {
    inflight?.abort();
    const ctrl = new AbortController();
    inflight = ctrl;
    set({ status: "running", error: null, playing: false });
    try {
      const res = await postTrace(get().buildRequest(), ctrl.signal);
      if (inflight !== ctrl) return;
      if (res.ok) {
        const t = res.trace;
        set({
          trace: t,
          error: t.error ?? null,
          step: 0,
          status: t.steps.length ? "ready" : "failed",
        });
      } else {
        set({ trace: res.trace ?? null, error: res.error, status: "failed", step: 0 });
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") {
        set({ status: "failed", error: { phase: "trace", message: String(e) } });
      }
    } finally {
      if (inflight === ctrl) inflight = null;
    }
  },

  edit: () => {
    inflight?.abort();
    set({ status: "idle", trace: null, error: null, step: 0, playing: false, hoverLine: null, focusLine: null });
  },

  setStep: (n) => {
    const total = get().trace?.steps.length ?? 0;
    if (!total) return;
    set({ step: Math.max(0, Math.min(total - 1, n)) });
  },
  next: () => {
    const { step, trace } = get();
    const total = trace?.steps.length ?? 0;
    if (step + 1 >= total) set({ playing: false });
    else set({ step: step + 1, ...(step + 2 >= total ? { playing: false } : {}) });
  },
  prev: () => set((s) => ({ step: Math.max(0, s.step - 1), playing: false })),
  setPlaying: (playing) => {
    const { step, trace } = get();
    const total = trace?.steps.length ?? 0;
    // pressing play at the end restarts from the beginning
    if (playing && total && step >= total - 1) set({ step: 0 });
    set({ playing });
  },
}));

/** Structure types offered in the UI (v1 + the v2 types enabled in 2.0.0). */
export const STRUCTURE_OPTIONS: { type: StructureType; label: string; group: "v1" | "v2" }[] = [
  { type: StructureType.ARRAY_1D, label: "Array 1D", group: "v1" },
  { type: StructureType.ARRAY_2D, label: "Array 2D / grid", group: "v1" },
  { type: StructureType.STRING, label: "String", group: "v1" },
  { type: StructureType.DP_1D, label: "DP 1D", group: "v1" },
  { type: StructureType.DP_2D, label: "DP 2D", group: "v1" },
  { type: StructureType.STACK, label: "Stack", group: "v1" },
  { type: StructureType.QUEUE, label: "Queue", group: "v1" },
  { type: StructureType.HASH_MAP, label: "Hash map", group: "v1" },
  { type: StructureType.HASH_SET, label: "Hash set", group: "v1" },
  { type: StructureType.LINKED_LIST, label: "Linked list", group: "v2" },
  { type: StructureType.TREE_BINARY, label: "Binary tree", group: "v2" },
  { type: StructureType.GRAPH, label: "Graph", group: "v2" },
  { type: StructureType.HEAP, label: "Heap / priority queue", group: "v2" },
  { type: StructureType.RECURSION_TREE, label: "Recursion tree", group: "v2" },
];
