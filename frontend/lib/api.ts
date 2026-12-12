import type {
  TraceError,
  TraceRequest,
  TraceResponse,
  ValidateRequest,
  ValidateResponse,
} from "@tracelab/types";

/** Same-origin: next.config.mjs proxies /api/* to the FastAPI backend. */

export type TraceResult =
  | { ok: true; trace: TraceResponse }
  | { ok: false; error: TraceError; trace?: TraceResponse };

export async function postTrace(req: TraceRequest, signal?: AbortSignal): Promise<TraceResult> {
  let res: Response;
  try {
    res = await fetch("/api/trace", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    return { ok: false, error: { phase: "trace", message: "Backend not reachable. Is the API running on port 8000?" } };
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, error: { phase: "trace", message: `Backend returned ${res.status} without a JSON body.` } };
  }
  // 422 from pydantic (malformed request) has {detail: [...]}, not our shape
  if (res.status === 422 && body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail: { msg: string; loc: (string | number)[] }[] }).detail;
    const first = detail?.[0];
    return {
      ok: false,
      error: { phase: "validate", message: first ? `${first.loc.slice(1).join(".")}: ${first.msg}` : "Invalid request." },
    };
  }
  const trace = body as TraceResponse;
  if (!res.ok && (!trace.steps || trace.steps.length === 0)) {
    return { ok: false, error: trace.error ?? { phase: "trace", message: `Request failed (${res.status}).` }, trace };
  }
  return { ok: true, trace };
}

/** Fast static validation (no sandbox compile) for hints and "detected:" suggestions. */
export async function postValidateFast(req: ValidateRequest, signal?: AbortSignal): Promise<ValidateResponse | null> {
  try {
    const res = await fetch("/api/validate?syntax=false", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(req),
      signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as ValidateResponse;
  } catch {
    return null;
  }
}
