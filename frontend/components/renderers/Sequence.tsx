"use client";

import type { StructureState, TraceEvent } from "@tracelab/types";
import { motion } from "framer-motion";

import { cn, formatCell, formatValue } from "@/lib/utils";

const MAX_SHOWN = 64;

/**
 * Stack: vertical LIFO, top at the top. A push slides the new card down from
 * above; a pop slides the removed card up and out (a "ghost" built from this
 * step's stack_pop events, so it also works when scrubbing backwards).
 */
export function StackView({
  state,
  events,
  stepKey,
  ids,
  prevIds,
}: {
  state: StructureState;
  events: TraceEvent[];
  stepKey: number;
  ids: string[] | null;
  prevIds: string[] | null;
}) {
  const values = (state.value as unknown[]) ?? [];
  const popped = events.filter((e) => e.kind === "stack_pop" && e.name === state.name).map((e) => (e as { value: unknown }).value);
  const old = new Set(prevIds ?? []);
  const items = values.map((v, i) => ({ v, id: ids?.[i] ?? `p${i}`, i })).reverse(); // top first
  const shown = items.slice(0, MAX_SHOWN);

  return (
    <div className="flex items-start gap-4">
      <div className="flex min-w-[96px] flex-col items-stretch gap-1">
        {popped.map((v, k) => (
          <motion.div
            key={`pop-${stepKey}-${k}`}
            className="rounded-md border border-danger/50 bg-danger/10 px-3 py-1.5 text-center font-mono text-[13px] text-danger"
            initial={{ y: 0, opacity: 1 }}
            animate={{ y: -14, opacity: 0 }}
            transition={{ duration: 0.45, ease: "easeIn" }}
            aria-hidden
          >
            {formatCell(v)}
          </motion.div>
        ))}
        {values.length === 0 && popped.length === 0 && <p className="font-mono text-[12px] text-subtle">empty</p>}
        {shown.map(({ v, id, i }, k) => {
          const isNew = Boolean(prevIds) && !old.has(id);
          return (
            <motion.div
              key={id}
              title={`${state.name} [${i}] = ${formatValue(v, 200)}${k === 0 ? " (top)" : ""}`}
              className={cn(
                "relative flex items-center justify-center rounded-md border px-3 py-1.5 font-mono text-[13px] tabular-nums",
                k === 0 ? "border-accent/70 bg-raised text-fg" : "border-border bg-bg text-fg/90",
              )}
              initial={isNew ? { y: -14, opacity: 0 } : false}
              animate={{ y: 0, opacity: 1 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
              <span className="truncate">{formatCell(v)}</span>
            </motion.div>
          );
        })}
        {items.length > MAX_SHOWN && (
          <p className="text-center text-[11px] text-subtle">+{items.length - MAX_SHOWN} more below</p>
        )}
      </div>
      {values.length > 0 && (
        <div className="flex flex-col gap-1 pt-1.5 text-[11px] text-muted">
          <span className="font-medium text-accent">← top</span>
          <span className="text-subtle">size {values.length}</span>
        </div>
      )}
    </div>
  );
}

/**
 * Queue: horizontal FIFO, front on the left. A push slides in from the right;
 * a pop leaves on the left (ghost from this step's queue_pop events).
 */
export function QueueView({
  state,
  events,
  stepKey,
  ids,
  prevIds,
}: {
  state: StructureState;
  events: TraceEvent[];
  stepKey: number;
  ids: string[] | null;
  prevIds: string[] | null;
}) {
  const values = (state.value as unknown[]) ?? [];
  const popped = events.filter((e) => e.kind === "queue_pop" && e.name === state.name).map((e) => (e as { value: unknown }).value);
  const old = new Set(prevIds ?? []);
  const circular = Boolean(state.flags?.circular);
  const isDeque = Boolean(state.flags?.deque);
  const shown = values.slice(0, MAX_SHOWN);

  return (
    <div className="space-y-1 overflow-x-auto pb-1">
      <div className="inline-flex items-start gap-1">
        {popped.map((v, k) => (
          <motion.div
            key={`pop-${stepKey}-${k}`}
            className="flex min-w-[44px] items-center justify-center self-start rounded-md border border-danger/50 bg-danger/10 px-2.5 py-2 font-mono text-[13px] text-danger"
            initial={{ x: 0, opacity: 1 }}
            animate={{ x: -14, opacity: 0 }}
            transition={{ duration: 0.45, ease: "easeIn" }}
            aria-hidden
          >
            {formatCell(v)}
          </motion.div>
        ))}
        {values.length === 0 && popped.length === 0 && <p className="font-mono text-[12px] text-subtle">empty</p>}
        {shown.map((v, i) => {
          const id = ids?.[i] ?? `q${i}`;
          const isNew = Boolean(prevIds) && !old.has(id);
          const front = i === 0;
          const back = i === values.length - 1;
          return (
            <motion.div
              key={id}
              className="flex flex-col items-center gap-1"
              initial={isNew ? { x: 14, opacity: 0 } : false}
              animate={{ x: 0, opacity: 1 }}
              transition={{ duration: 0.3, ease: "easeOut" }}
            >
              <div
                title={`${state.name} [${i}] = ${formatValue(v, 200)}`}
                className={cn(
                  "flex min-w-[44px] items-center justify-center rounded-md border px-2.5 py-2 font-mono text-[13px] tabular-nums",
                  front || back ? "border-accent/60 bg-raised" : "border-border bg-bg",
                )}
              >
                <span className="truncate">{formatCell(v)}</span>
              </div>
              <span className="h-3 font-mono text-[10px] leading-3 text-accent">
                {front && back ? "front·back" : front ? "front" : back ? "back" : ""}
              </span>
            </motion.div>
          );
        })}
        {values.length > MAX_SHOWN && <span className="self-center text-[11px] text-subtle">+{values.length - MAX_SHOWN} more</span>}
      </div>
      {(circular || isDeque) && values.length > 0 && (
        <p className="text-[11px] text-subtle">
          {circular ? "circular: the slot after back wraps to front" : "deque: push/pop at both ends"}
        </p>
      )}
    </div>
  );
}
