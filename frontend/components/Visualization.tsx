"use client";

import { StructureType, type StructureState, type TraceEvent, type TraceStep } from "@tracelab/types";
import { motion } from "framer-motion";
import { AlertTriangle, Loader2 } from "lucide-react";

import { useMemo } from "react";

import { Array1D } from "@/components/renderers/Array1D";
import { Grid2D } from "@/components/renderers/Grid2D";
import { KeyedView } from "@/components/renderers/Keyed";
import { RawValue } from "@/components/renderers/RawValue";
import { DP1D, StringView } from "@/components/renderers/Row1D";
import { QueueView, StackView } from "@/components/renderers/Sequence";
import { Badge } from "@/components/ui/badge";
import { Panel } from "@/components/ui/panel";
import { analyzeTrace, resolveOverlay, type TraceAnalysis } from "@/lib/analysis";
import { describeStep } from "@/lib/describe";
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
  if (!error) return null;
  const hasSteps = Boolean(trace?.steps.length);
  return (
    <div role="alert" className="flex items-start gap-2.5 rounded-md border border-danger/30 bg-danger/10 px-3 py-2.5">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-danger" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-[13px] font-medium text-danger">
          {PHASE_LABEL[error.phase] ?? "Error"}
          {error.line ? <span className="ml-2 font-mono text-[12px] font-normal">line {error.line}</span> : null}
        </p>
        <pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-5 text-fg/90">{error.message}</pre>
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

interface RenderCtx {
  step: TraceStep;
  prev?: TraceStep;
  stepIndex: number;
  analysis: TraceAnalysis;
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
    default:
      return <RawValue state={state} />;
  }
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

/** Minimal text views until the animated renderers of Phase 4. */
function ViewsPreview({ step }: { step: TraceStep }) {
  const cs = step.views.call_stack;
  const bt = step.views.backtrack_path;
  if (!cs && !bt) return null;
  return (
    <div className="grid gap-3 xl:grid-cols-2">
      {cs && (
        <Panel title="Call stack" meta={<span className="font-mono text-[11px] text-subtle">depth {cs.depth}</span>}>
          <ol className="flex flex-col-reverse gap-1">
            {cs.frames.map((f, i) => (
              <li
                key={f.frame_id}
                className={cn(
                  "truncate rounded-md border px-2 py-1 font-mono text-[12px]",
                  i === cs.frames.length - 1 ? "border-accent/60 text-fg" : "border-border text-muted",
                )}
              >
                {f.fn_name}({Object.entries(f.args).map(([k, v]) => `${k}=${formatValue(v, 16)}`).join(", ")})
                <span className="ml-2 text-subtle">L{f.line}</span>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[11px] text-subtle">Animated call stack arrives in Phase 4.</p>
        </Panel>
      )}
      {bt && (
        <Panel title="Backtracking path" meta={<span className="font-mono text-[11px] text-subtle">depth {bt.depth}</span>}>
          <p className="font-mono text-[13px]">
            {bt.path.length ? bt.path.map((v) => `[${formatValue(v, 12)}]`).join(" → ") : <span className="text-subtle">empty</span>}
          </p>
          <p className="mt-2 text-[11px] text-subtle">Animated path chips arrive in Phase 4.</p>
        </Panel>
      )}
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
  const ctx: RenderCtx = { step, prev, stepIndex, analysis };

  return (
    <div className="space-y-3">
      <ErrorBanner />
      <StepStoryBar step={step} prev={prev} />
      {primaryState && <StructurePanel state={primaryState} ctx={ctx} primary />}
      {secondary.length > 0 && (
        <div className="grid gap-3 xl:grid-cols-2">
          {secondary.map((s) => (
            <StructurePanel key={s.name} state={s} ctx={ctx} primary={false} />
          ))}
        </div>
      )}
      <ViewsPreview step={step} />
      <VariablesPanel step={step} hinted={hinted} stepKey={stepIndex} />
      <OutputPanel step={step} prev={prev} />
    </div>
  );
}
