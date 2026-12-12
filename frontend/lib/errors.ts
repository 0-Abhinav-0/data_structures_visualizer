import type { TraceError, TraceResponse } from "@tracelab/types";

export interface ErrorLine {
  line: number | null;
  text: string;
}

/**
 * Split an error message into rows, pulling out "line N: …" prefixes so each
 * compile diagnostic can link to its line (the backend formats compile errors
 * as one "line N: message" per row).
 */
export function errorRows(error: TraceError): ErrorLine[] {
  const rows = error.message.split("\n").filter((r) => r.trim() !== "");
  const out = rows.map((r) => {
    const m = r.match(/^line (\d+):\s*(.*)$/);
    return m ? { line: Number(m[1]), text: m[2] } : { line: null, text: r };
  });
  if (error.line && !out.some((r) => r.line === error.line) && out.length === 1) out[0].line = error.line;
  return out;
}

/** Every line the editor should mark red for this error. */
export function errorLines(error: TraceError | null): number[] {
  if (!error) return [];
  const lines = new Set<number>();
  if (error.line) lines.add(error.line);
  if (error.phase === "compile") for (const r of errorRows(error)) if (r.line) lines.add(r.line);
  return [...lines].sort((a, b) => a - b);
}

const REASON_TEXT: Record<string, (limitSteps: number) => string> = {
  max_steps: (n) => `it reached the ${n.toLocaleString("en-US")}-step limit (max steps)`,
  timeout: () => "the program ran past its time limit",
  trace_budget: () => "the tracer's time budget ran out",
};

/**
 * Plain-language notice for a truncated trace, or null. A timeout already has
 * its own run-error banner, so it gets no second notice.
 */
export function truncationNotice(trace: TraceResponse, maxSteps: number): string | null {
  if (!trace.truncated) return null;
  if (trace.truncation_reason === "timeout" && trace.error?.phase === "run") return null;
  const why = (REASON_TEXT[trace.truncation_reason ?? ""] ?? (() => "a limit was reached"))(maxSteps);
  const tip =
    trace.truncation_reason === "max_steps"
      ? " Raise max steps under Input → Advanced, or use a smaller input."
      : " Try a smaller input.";
  return `The trace stopped early: ${why}. Showing the first ${trace.steps.length.toLocaleString("en-US")} steps.${tip}`;
}
