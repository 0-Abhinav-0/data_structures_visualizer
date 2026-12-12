import type { StructureState } from "@tracelab/types";

/** One row per line for 2-D values, one item per line for maps; compact JSON otherwise. */
function compact(value: unknown): string {
  const j = (v: unknown) => {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  };
  if (Array.isArray(value) && value.length > 0 && value.every((r) => Array.isArray(r))) {
    const rows = value.map((r) => j(r));
    return "[\n" + rows.map((r, i) => `  ${r}${i < rows.length - 1 ? "," : ""}`).join("\n") + "\n]";
  }
  return j(value);
}

/** Placeholder for types whose dedicated renderer lands in Phase 3: real data, plainly shown. */
export function RawValue({ state }: { state: StructureState }) {
  return (
    <div className="space-y-2">
      <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all rounded-md bg-bg px-2.5 py-2 font-mono text-[12px] leading-5 text-fg/90">
        {compact(state.value)}
      </pre>
      <p className="text-[11px] text-subtle">Raw value. The dedicated {state.type} renderer arrives in Phase 3.</p>
    </div>
  );
}
