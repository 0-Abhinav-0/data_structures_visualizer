"use client";

import {
  StructureType,
  type BinaryTreeValue,
  type GraphValue,
  type HeapValue,
  type LinkedListValue,
  type RecursionTreeValue,
  type StructureState,
  type TraceStep,
} from "@tracelab/types";
import { motion } from "framer-motion";
import { AlertTriangle, Info, Loader2 } from "lucide-react";

import { useMemo } from "react";

import { Array1D } from "@/components/renderers/Array1D";
import { Grid2D } from "@/components/renderers/Grid2D";
import { KeyedView } from "@/components/renderers/Keyed";
import { RawValue } from "@/components/renderers/RawValue";
import { DP1D, StringView } from "@/components/renderers/Row1D";
import { QueueView, StackView } from "@/components/renderers/Sequence";
import { BinaryTreeView } from "@/components/renderers/v2/BinaryTreeView";
import { GraphView } from "@/components/renderers/v2/GraphView";
import { HeapView } from "@/components/renderers/v2/HeapView";
import { LinkedListView } from "@/components/renderers/v2/LinkedListView";
import { RecursionTreeView } from "@/components/renderers/v2/RecursionTreeView";
import { BacktrackPathView } from "@/components/views/BacktrackPathView";
import { CallStackView } from "@/components/views/CallStackView";
import { Badge } from "@/components/ui/badge";
import { Panel } from "@/components/ui/panel";
import { analyzeTrace, resolveOverlay, type TraceAnalysis } from "@/lib/analysis";
import { describeStep } from "@/lib/describe";
import { errorRows, truncationNotice } from "@/lib/errors";
import { buildCallStackModel, buildPathModel, collectFrameNames } from "@/lib/views";
import { useTraceLab } from "@/lib/store";
import { cn, formatValue } from "@/lib/utils";

const PHASE_LABEL: Record<string, string> = {
  compile: "Compile error",
  run: "Runtime error",
  trace: "Tracer error",
  validate: "Invalid selection",
};

function ErrorBanner() {
  const error = useTraceLab((s) => s.error);
  const trace = useTraceLab((s) => s.trace);
  const setStep = useTraceLab((s) => s.setStep);
  const requestFocusLine = useTraceLab((s) => s.requestFocusLine);
  if (!error) return null;
  const hasSteps = Boolean(trace?.steps.length);
  const rows = errorRows(error);
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-md border border-danger/30 bg-danger/10 px-3 py-2.5">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-[13px] font-medium text-danger">
          {PHASE_LABEL[error.phase] ?? "Error"}
          {rows.length > 1 && <span className="ml-2 text-[12px] font-normal">{rows.length} problems</span>}
        </p>
        <ul className="space-y-0.5">
          {rows.map((r, i) => (
            <li key={i} className="flex items-baseline gap-2 font-mono text-[12px] leading-5 text-fg/90">
              {r.line ? (
                <button
                  type="button"
                  onClick={() => requestFocusLine(r.line!)}
                  className="shrink-0 rounded-sm text-danger underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger/50"
                  title={`Show line ${r.line} in the editor`}
                >
                  L{r.line}
                </button>
              ) : null}
              <span className="min-w-0 whitespace-pre-wrap break-words">{r.text}</span>
            </li>
          ))}
        </ul>
      </div>
      {hasSteps && (
        <button
          className="shrink-0 text-[12px] text-muted underline-offset-2 hover:text-fg hover:underline"
          onClick={() => setStep(trace!.steps.length - 1)}
        >
          Go to last step
        </button>
      )}
    </div>
  );
}

/** A trace that stopped early says so plainly (spec: "a clear UI notice"). */
function TruncationBanner() {
  const trace = useTraceLab((s) => s.trace);
  const maxSteps = useTraceLab((s) => s.limits.max_steps);
  const setStep = useTraceLab((s) => s.setStep);
  if (!trace) return null;
  const text = truncationNotice(trace, maxSteps);
  if (!text) return null;
  return (
    <div role="status" className="flex items-start gap-2.5 rounded-md border border-accent/30 bg-accent-soft px-3 py-2.5">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
      <p className="min-w-0 flex-1 text-[12.5px] leading-5 text-fg/90">{text}</p>
      <button
        className="shrink-0 text-[12px] text-muted underline-offset-2 hover:text-fg hover:underline"
        onClick={() => setStep(trace.steps.length - 1)}
      >
        Go to last step
      </button>
    </div>
  );
}

interface RenderCtx {
  step: TraceStep;
  prev?: TraceStep;
  stepIndex: number;
  analysis: TraceAnalysis;
  frameNames: Map<number, string>;
}

function StructureBody({ state, ctx }: { state: StructureState; ctx: RenderCtx }) {
  if (!state.in_scope) return <p className="text-[12px] text-subtle">not found in scope at this step</p>;
  if (state.error) return <p className="font-mono text-[12px] text-danger">{state.error}</p>;
  const { step, prev, stepIndex, analysis } = ctx;
  const events = step.events;
  const name = state.name;
  const memo = state.flags?.mode !== "tab";
  const arrows = analysis.deps.get(stepIndex)?.get(name) ?? [];
  const maxChars = analysis.maxText.get(name) ?? 2;
  switch (state.type) {
    case StructureType.ARRAY_1D:
      return <Array1D state={state} events={events} stepKey={stepIndex} />;
    case StructureType.DP_1D: {
      const base = new Set<string>();
      for (const [k, at] of analysis.base.get(name) ?? []) if (at <= stepIndex) base.add(k);
      return <DP1D state={state} events={events} stepKey={stepIndex} memo={memo} arrows={arrows} baseCells={base} maxChars={maxChars} />;
    }
    case StructureType.DP_2D:
      return <Grid2D state={state} events={events} stepKey={stepIndex} dp memo={memo} arrows={arrows} maxChars={maxChars} />;
    case StructureType.ARRAY_2D: {
      const overlay = state.flags?.overlay
        ? resolveOverlay(state.flags.overlay, name, state.value as unknown[][], step.locals)
        : undefined;
      return <Grid2D state={state} events={events} stepKey={stepIndex} dp={false} memo={false} arrows={[]} maxChars={maxChars} overlay={overlay} />;
    }
    case StructureType.STRING:
      return <StringView state={state} events={events} stepKey={stepIndex} />;
    case StructureType.STACK:
    case StructureType.QUEUE: {
      const ids = analysis.seqIds.get(name);
      const View = state.type === StructureType.STACK ? StackView : QueueView;
      return <View state={state} events={events} stepKey={stepIndex} ids={ids?.[stepIndex] ?? null} prevIds={stepIndex > 0 ? ids?.[stepIndex - 1] ?? null : null} />;
    }
    case StructureType.HASH_MAP:
    case StructureType.HASH_SET: {
      const before = prev?.structures[name];
      return (
        <KeyedView
          state={state}
          events={events}
          stepKey={stepIndex}
          order={analysis.keyOrder.get(name)}
          prevValue={before?.in_scope ? before.value : undefined}
        />
      );
    }
    // ---- v2 (2.0.0) ----
    case StructureType.LINKED_LIST:
      return <LinkedListView state={state} prevValue={prevOf<LinkedListValue>(prev, name)} stepKey={stepIndex} />;
    case StructureType.TREE_BINARY:
      return <BinaryTreeView state={state} prevValue={prevOf<BinaryTreeValue>(prev, name)} stepKey={stepIndex} />;
    case StructureType.GRAPH:
      return (
        <GraphView
          state={state}
          prevValue={prevOf<GraphValue>(prev, name)}
          events={events}
          locals={step.locals}
          directed={analysis.graphDirected.get(name) ?? (state.value as GraphValue).directed}
          stableCount={analysis.graphNodes.get(name) ?? 0}
        />
      );
    case StructureType.HEAP:
      return <HeapView state={state} prevValue={prevOf<HeapValue>(prev, name)} stepKey={stepIndex} />;
    case StructureType.RECURSION_TREE:
      return <RecursionTreeView state={state} prevValue={prevOf<RecursionTreeValue>(prev, name)} stepKey={stepIndex} />;
    default:
      return <RawValue state={state} />;
  }
}

/** The previous step's value of a structure, when it was in scope (for change animations). */
function prevOf<T>(prev: TraceStep | undefined, name: string): T | undefined {
  const st = prev?.structures[name];
  return st?.in_scope && st.value !== null && !st.error ? (st.value as T) : undefined;
}

function flagLabel(state: StructureState, k: string, v: unknown): string {
  if (k === "ordered" && v === true && (state.type === StructureType.HASH_MAP || state.type === StructureType.HASH_SET)) return "sorted";
  return v === true ? k : `${k}: ${v}`;
}

function StructurePanel({ state, ctx, primary }: { state: StructureState; ctx: RenderCtx; primary: boolean }) {
  const flags = Object.entries(state.flags ?? {}).filter(([k, v]) => k !== "primary" && v !== undefined && v !== false);
  const length = Array.isArray(state.value) ? state.value.length : typeof state.value === "string" ? state.value.length : undefined;
  return (
    <Panel
      title={<span className="font-mono normal-case tracking-normal text-fg">{state.name}</span>}
      meta={
        <>
          <Badge>{state.type}</Badge>
          {flags.map(([k, v]) => (
            <Badge key={k} variant={k === "ordered" ? "accent" : "neutral"}>
              {flagLabel(state, k, v)}
            </Badge>
          ))}
          {state.in_scope && length !== undefined && (
            <span className="font-mono text-[11px] text-subtle">len {state.length ?? length}</span>
          )}
          {state.truncated && <Badge variant="danger">showing first {length}</Badge>}
        </>
      }
      bodyClassName={primary ? "p-4" : "p-3"}
    >
      <StructureBody state={state} ctx={ctx} />
    </Panel>
  );
}

function VariablesPanel({ step, hinted, stepKey }: { step: TraceStep; hinted: Set<string>; stepKey: number }) {
  const changed = new Set(step.events.filter((e) => e.kind === "var_write").map((e) => (e as { name: string }).name));
  const entries = Object.entries(step.locals).filter(([k]) => !hinted.has(k));
  return (
    <Panel title="Variables" meta={<span className="font-mono text-[11px] text-subtle">active frame</span>}>
      {entries.length === 0 ? (
        <p className="text-[12px] text-subtle">no local variables at this step</p>
      ) : (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-1">
          {entries.map(([k, v]) => {
            const hot = changed.has(k);
            return (
              <div
                key={k}
                title={`${k} = ${formatValue(v, 400)}`}
                className={cn(
                  "relative flex items-baseline gap-1.5 overflow-hidden rounded-md border px-2 py-1 font-mono text-[12px]",
                  hot ? "border-accent/60" : "border-transparent bg-bg",
                )}
              >
                {hot && (
                  <motion.span
                    key={`f-${stepKey}`}
                    className="absolute inset-0 bg-accent"
                    initial={{ opacity: 0.5 }}
                    animate={{ opacity: 0 }}
                    transition={{ duration: 0.3 }}
                    aria-hidden
                  />
                )}
                <span className="relative text-muted">{k}</span>
                <span className="relative truncate text-fg">{formatValue(v, 60)}</span>
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

function OutputPanel({ step, prev }: { step: TraceStep; prev?: TraceStep }) {
  const trace = useTraceLab((s) => s.trace);
  const expected = useTraceLab((s) => s.expectedOutput);
  const out = step.stdout_so_far ?? "";
  const before = prev?.stdout_so_far ?? "";
  const fresh = out.startsWith(before) ? out.slice(before.length) : "";
  const stable = fresh ? before : out;
  const finalOut = trace?.program_stdout;
  const verdict =
    expected.trim() && typeof finalOut === "string" ? (finalOut.trimEnd() === expected.trimEnd() ? "match" : "differs") : null;
  return (
    <Panel
      title="Output"
      meta={
        verdict && (
          <Badge variant={verdict === "match" ? "hit" : "danger"}>
            {verdict === "match" ? "matches expected" : "differs from expected"}
          </Badge>
        )
      }
    >
      <pre className="max-h-40 min-h-[2.5rem] overflow-auto whitespace-pre-wrap break-all rounded-md bg-bg px-2.5 py-2 font-mono text-[12px] leading-5">
        {stable}
        {fresh && <span className="rounded-sm bg-accent-soft text-accent">{fresh}</span>}
        {!out && <span className="text-subtle">nothing printed yet at this step</span>}
      </pre>
      {step.stderr_so_far && (
        <pre className="mt-2 max-h-24 overflow-auto whitespace-pre-wrap rounded-md bg-danger/10 px-2.5 py-2 font-mono text-[12px] text-danger">
          {step.stderr_so_far}
        </pre>
      )}
      {trace?.command && (
        <p className="mt-2 truncate font-mono text-[11px] text-subtle" title={trace.command}>
          $ {trace.command}
        </p>
      )}
    </Panel>
  );
}

/** Runtime views (Phase 4): animated call stack and backtracking path. */
function RuntimeViews({ ctx, pathName }: { ctx: RenderCtx; pathName: string }) {
  const { step, prev, stepIndex, frameNames } = ctx;
  const cs = buildCallStackModel(step, prev, frameNames);
  const bt = buildPathModel(step);
  if (!cs && !bt) return null;
  return (
    <div className={cn("grid gap-3", cs && bt && "xl:grid-cols-2")}>
      {cs && <CallStackView model={cs} stepKey={stepIndex} />}
      {bt && <BacktrackPathView model={bt} name={pathName} stepKey={stepIndex} />}
    </div>
  );
}

const MAX_ITEMS = 6;

/**
 * Ties the picture to the code: "Line 6 ran → arr[1]: 4 → 8", then what the
 * next line will read. Matches the "◀ ran" / "next" markers in the editor.
 */
function StepStoryBar({ step, prev }: { step: TraceStep; prev?: TraceStep }) {
  if (!prev) {
    return (
      <div className="rounded-md border border-border bg-panel px-3 py-2 text-[12px] text-muted">
        Paused <span className="text-fg">before</span> line <span className="font-mono text-fg">{step.line}</span> runs,
        so nothing has happened yet. Press <span className="text-fg">Next</span> or <span className="text-fg">Play</span>.
        Afterwards, <span className="text-accent">◀ ran</span> marks the line that caused what you see, and{" "}
        <span className="text-fg">next</span> marks the line about to run.
      </div>
    );
  }
  const { changes, reads } = describeStep(step, prev);
  const shown = changes.slice(0, MAX_ITEMS);
  return (
    <div className="rounded-md border border-l-2 border-border border-l-accent bg-panel px-3 py-2" aria-live="polite">
      <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[12px]">
        <span className="shrink-0 font-medium text-accent">Line {prev.line} ran</span>
        {shown.length === 0 ? (
          <span className="text-subtle">no visible change</span>
        ) : (
          shown.map((c, i) => (
            <span key={i} className="rounded-[4px] bg-bg px-1.5 py-px font-mono text-[12px] text-fg">
              {c}
            </span>
          ))
        )}
        {changes.length > MAX_ITEMS && <span className="text-subtle">+{changes.length - MAX_ITEMS} more</span>}
      </p>
      <p className="mt-1 text-[12px] text-muted">
        Next: line <span className="font-mono text-fg">{step.line}</span>
        {reads.length > 0 && (
          <>
            {" "}reads <span className="font-mono text-fg">{reads.slice(0, 4).join(", ")}</span>
          </>
        )}
      </p>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 text-center">
      <p className="text-[14px] font-medium">Nothing traced yet</p>
      <p className="max-w-sm text-[13px] text-muted">
        Pick the variables to visualize in Input, then press <span className="text-fg">Run</span>. The program is compiled and
        executed in a sandbox and every step is recorded.
      </p>
    </div>
  );
}

function Running() {
  return (
    <div className="flex h-full min-h-[240px] items-center justify-center gap-2 text-[13px] text-muted">
      <Loader2 className="h-4 w-4 animate-spin text-accent" />
      Compiling and tracing in the sandbox…
    </div>
  );
}

export function Visualization() {
  const status = useTraceLab((s) => s.status);
  const trace = useTraceLab((s) => s.trace);
  const stepIndex = useTraceLab((s) => s.step);
  // history-derived annotations (DP arrows, stable ids, row order), once per trace
  const analysis = useMemo(() => (trace?.steps.length ? analyzeTrace(trace.steps) : null), [trace]);
  const frameNames = useMemo(() => (trace?.steps.length ? collectFrameNames(trace.steps) : new Map<number, string>()), [trace]);
  // the path variable is fixed while replaying (inputs are locked)
  const backtrackVar = useTraceLab((s) => s.backtrackVar);

  if (status === "running") return <Running />;
  if (!trace || !trace.steps.length || !analysis) {
    return (
      <div className="space-y-3">
        <ErrorBanner />
        {status !== "failed" && <EmptyState />}
      </div>
    );
  }

  const step = trace.steps[stepIndex];
  const prev = stepIndex > 0 ? trace.steps[stepIndex - 1] : undefined;
  const states = Object.values(step.structures);
  const primaryState = states.find((s) => s.flags?.primary) ?? states[0];
  const secondary = states.filter((s) => s !== primaryState);
  const hinted = new Set(Object.keys(step.structures));
  const ctx: RenderCtx = { step, prev, stepIndex, analysis, frameNames };

  return (
    <div className="space-y-3">
      <ErrorBanner />
      <TruncationBanner />
      <StepStoryBar step={step} prev={prev} />
      {primaryState && <StructurePanel state={primaryState} ctx={ctx} primary />}
      {secondary.length > 0 && (
        <div className="grid gap-3 xl:grid-cols-2">
          {secondary.map((s) => (
            <StructurePanel key={s.name} state={s} ctx={ctx} primary={false} />
          ))}
        </div>
      )}
      <RuntimeViews ctx={ctx} pathName={backtrackVar} />
      <VariablesPanel step={step} hinted={hinted} stepKey={stepIndex} />
      <OutputPanel step={step} prev={prev} />
    </div>
  );
}
