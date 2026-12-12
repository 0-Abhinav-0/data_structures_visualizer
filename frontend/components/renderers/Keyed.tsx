"use client";

import { StructureType, type StructureState, type TraceEvent } from "@tracelab/types";
import { motion } from "framer-motion";

import { cn, formatCell, formatValue } from "@/lib/utils";

const key = (k: unknown) => JSON.stringify(k);

/**
 * HashMap (key → value) and HashSet (key only).
 *   map_insert (new key) → row fades in with an accent flash
 *   map_insert (existing) → value cell flashes
 *   map_erase            → row fades out in red (ghost from this step's event)
 *   map_lookup (next line) → found: row outlined + pulse; missing: dashed "not found" chip
 * Unordered containers keep first-seen row order (no jumping on rehash);
 * ordered ones (std::map / std::set) keep the container's sorted order.
 */
export function KeyedView({
  state,
  events,
  stepKey,
  order,
  prevValue,
}: {
  state: StructureState;
  events: TraceEvent[];
  stepKey: number;
  order?: Map<string, number>;
  prevValue?: unknown;
}) {
  const isMap = state.type === StructureType.HASH_MAP;
  const ordered = Boolean(state.flags?.ordered);
  const raw = (state.value as unknown[]) ?? [];
  const rows: { k: unknown; v?: unknown }[] = raw.map((item) =>
    isMap && Array.isArray(item) ? { k: item[0], v: item[1] } : { k: item },
  );
  if (!ordered && order) rows.sort((a, b) => (order.get(key(a.k)) ?? 1e9) - (order.get(key(b.k)) ?? 1e9));

  const prevKeys = new Set(
    Array.isArray(prevValue) ? prevValue.map((item) => key(isMap && Array.isArray(item) ? item[0] : item)) : [],
  );
  const prevVals = new Map<string, unknown>(
    isMap && Array.isArray(prevValue) ? prevValue.map((item) => [key((item as unknown[])[0]), (item as unknown[])[1]]) : [],
  );
  const inserted = new Set<string>();
  const updated = new Set<string>();
  const erased: unknown[] = [];
  const found = new Set<string>();
  const missing: unknown[] = [];
  for (const e of events) {
    if (e.kind === "map_insert" && e.name === state.name) (prevKeys.has(key(e.key)) ? updated : inserted).add(key(e.key));
    if (e.kind === "map_erase" && e.name === state.name) erased.push(e.key);
    if (e.kind === "map_lookup" && e.name === state.name) {
      if (e.found) found.add(key(e.key));
      else if (!missing.some((m) => key(m) === key(e.key))) missing.push(e.key);
    }
  }

  const cols = isMap ? "grid-cols-[minmax(56px,auto)_minmax(0,1fr)]" : "grid-cols-[minmax(56px,1fr)]";

  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-md border border-border">
        <div className={cn("grid border-b border-border bg-raised px-2.5 py-1 text-[11px] font-medium uppercase tracking-wider text-muted", cols)}>
          <span>key</span>
          {isMap && <span className="pl-3">value</span>}
        </div>
        {rows.length === 0 && erased.length === 0 && <p className="px-2.5 py-2 font-mono text-[12px] text-subtle">empty</p>}
        <div className="max-h-[50vh] overflow-y-auto">
          {rows.map(({ k, v }) => {
            const kk = key(k);
            const isNew = inserted.has(kk);
            const isUpd = updated.has(kk);
            const looked = found.has(kk);
            return (
              <motion.div
                key={kk}
                title={isMap ? `${state.name}[${formatValue(k, 60)}] = ${formatValue(v, 200)}` : `${formatValue(k, 200)} ∈ ${state.name}`}
                className={cn(
                  "relative grid items-center border-b border-border/60 px-2.5 py-1.5 font-mono text-[13px] last:border-b-0",
                  cols,
                  looked && "outline outline-1 -outline-offset-1 outline-accent",
                )}
                initial={isNew ? { opacity: 0 } : false}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3 }}
              >
                {(isNew || looked) && (
                  <motion.span
                    key={`f-${stepKey}`}
                    className="absolute inset-0 bg-accent"
                    initial={{ opacity: isNew ? 0.5 : 0.3 }}
                    animate={{ opacity: 0 }}
                    transition={{ duration: 0.35 }}
                    aria-hidden
                  />
                )}
                <span className="relative truncate text-fg">{formatCell(k)}</span>
                {isMap && (
                  <span className="relative min-w-0 pl-3">
                    {isUpd && (
                      <motion.span
                        key={`u-${stepKey}`}
                        className="absolute inset-y-0 left-1 right-0 rounded-sm bg-accent"
                        initial={{ opacity: 0.6 }}
                        animate={{ opacity: 0 }}
                        transition={{ duration: 0.3 }}
                        aria-hidden
                      />
                    )}
                    <span className="relative block truncate text-fg/90">
                      {formatValue(v, 60)}
                      {isUpd && prevVals.has(kk) && (
                        <span className="ml-2 text-[11px] text-subtle">was {formatValue(prevVals.get(kk), 20)}</span>
                      )}
                    </span>
                  </span>
                )}
              </motion.div>
            );
          })}
          {erased.map((k, i) => (
            <motion.div
              key={`erase-${stepKey}-${i}`}
              className={cn("grid items-center bg-danger/10 px-2.5 py-1.5 font-mono text-[13px] text-danger", cols)}
              initial={{ opacity: 1, backgroundColor: "rgba(239, 68, 68, 0.28)" }}
              animate={{ opacity: 0.85, backgroundColor: "rgba(239, 68, 68, 0.08)" }}
              transition={{ duration: 0.6, ease: "easeOut" }}
              title={`${formatValue(k, 60)} erased`}
            >
              <span className="truncate line-through">{formatCell(k)}</span>
              {isMap ? <span className="pl-3 text-[11px]">erased</span> : null}
            </motion.div>
          ))}
        </div>
      </div>
      {missing.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {missing.map((k, i) => (
            <span key={i} className="rounded-md border border-dashed border-subtle px-2 py-0.5 font-mono text-[12px] text-muted">
              {formatCell(k)} not found
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
