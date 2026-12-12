import type { TraceRequest, TraceResponse } from "@tracelab/types";

/** Versioned envelope so exported files stay readable as the app evolves. */
export interface TraceExport {
  format: "tracelab-trace";
  version: 1;
  exported_at: string;
  /** what was traced (source, stdin, structures, views, limits) */
  request: TraceRequest;
  /** the full server response: every step, errors, truncation, command */
  response: TraceResponse;
}

export function buildExport(request: TraceRequest, response: TraceResponse, now = new Date()): TraceExport {
  return { format: "tracelab-trace", version: 1, exported_at: now.toISOString(), request, response };
}

export function exportFileName(response: TraceResponse, now = new Date()): string {
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, "-");
  return `tracelab-${stamp}-${response.trace_id.slice(0, 8)}.json`;
}

/** Trigger a browser download of the trace (no server round-trip). */
export function downloadExport(request: TraceRequest, response: TraceResponse): string {
  const data = buildExport(request, response);
  const name = exportFileName(response);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // give the browser a moment to start the download before revoking
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return name;
}
