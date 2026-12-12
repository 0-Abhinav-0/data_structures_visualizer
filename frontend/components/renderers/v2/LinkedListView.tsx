"use client";

import type { LinkedListValue, StructureState } from "@tracelab/types";
import { motion } from "framer-motion";
import { Fragment } from "react";

import { linkedChains } from "@/lib/layout";
import { cn, formatCell, formatValue } from "@/lib/utils";
import { listChanges } from "@/lib/v2";

/**
 * Linked list: one row per chain of `next` links. The hinted variable and the
 * running call's pointers (curr, prev, nxt…) are tags above the node they
 * point at; a pointer to null is listed below. A changed link lights up, a
 * new node fades in, a changed value flashes. Detached pieces (mid-reversal)
 * stay visible as their own rows.
 */
export function LinkedListView({ state, prevValue, stepKey }: { state: StructureState; prevValue?: LinkedListValue; stepKey: number }) {
  const v = state.value as LinkedListValue;
  if (!v.nodes.length) {
    return <p className="font-mono text-[12px] text-subtle">empty list ({state.name} is null)</p>;
  }
  const ch = listChanges(prevValue, v);
  const byId = new Map(v.nodes.map((n) => [n.id, n]));
  const chains = linkedChains(v.nodes, v.anchor);
  const rowOf = new Map<string, number>();
  chains.forEach((c, r) => c.forEach((id) => rowOf.set(id, r)));

  // tags: the hint variable, then the running call's pointers
  const tags = new Map<string, string[]>();
  const addTag = (id: string | null, label: string) => {
    if (!id) return;
    tags.set(id, [...(tags.get(id) ?? []), label]);
  };
  addTag(v.anchor, state.name);
  const nullPointers: string[] = v.anchor ? [] : [state.name];
  for (const [name, id] of Object.entries(v.pointers)) {
    if (name === state.name && id === v.anchor) continue; // same variable seen twice
    const label = name === state.name ? `${name} (${v.frame_fn})` : name;
    if (id) addTag(id, label);
    else nullPointers.push(label);
  }
  const arrow = v.doubly ? "⇄" : "→";

  return (
    <div className="space-y-3">
      {v.cycle && <p className="text-[12px] font-medium text-danger">cycle detected: following next never reaches null</p>}
      <div className="space-y-3 overflow-x-auto pb-1">
        {chains.map((chain, r) => {
          const last = byId.get(chain[chain.length - 1])!;
          const tail = last.next;
          return (
            <div key={r} className="flex items-end gap-1" aria-label={`chain ${r + 1}`}>
              {chain.map((id, i) => {
                const n = byId.get(id)!;
                const linkChanged = ch.linkChanged.has(id);
                const valueChanged = ch.valueChanged.has(id);
                return (
                  <Fragment key={id}>
                    <div className="flex flex-col items-center gap-1">
                      <div className="flex min-h-[16px] flex-col items-center justify-end gap-0.5">
                        {(tags.get(id) ?? []).map((t) => (
                          <span key={t} className="whitespace-nowrap rounded-sm bg-accent-soft px-1 font-mono text-[10.5px] leading-4 text-accent">
                            {t}
                          </span>
                        ))}
                      </div>
                      <motion.div
                        title={`${formatValue(n.val, 80)}  @ ${id}${valueChanged ? `  (was ${formatValue(ch.valueChanged.get(id), 40)})` : ""}`}
                        className={cn(
                          "relative flex h-10 min-w-[48px] items-center overflow-hidden rounded-md border bg-bg font-mono text-[13px]",
                          tags.has(id) ? "border-accent/70" : "border-border",
                        )}
                        initial={ch.added.has(id) ? { opacity: 0, scale: 0.85 } : false}
                        animate={{ opacity: 1, scale: 1 }}
                        transition={{ duration: 0.3 }}
                      >
                        {valueChanged && (
                          <motion.span key={`f-${stepKey}`} className="absolute inset-0 bg-accent" initial={{ opacity: 0.8 }} animate={{ opacity: 0 }} transition={{ duration: 0.3 }} aria-hidden />
                        )}
                        <span className="relative px-2.5 text-fg">{formatCell(n.val)}</span>
                        <span className={cn("relative h-full w-3 border-l", linkChanged ? "border-accent bg-accent/30" : "border-border bg-raised")} aria-hidden />
                      </motion.div>
                    </div>
                    {i < chain.length - 1 ? (
                      <Link changed={ch.linkChanged.has(id)} glyph={arrow} stepKey={stepKey} />
                    ) : (
                      <>
                        <Link changed={ch.linkChanged.has(id)} glyph={arrow} stepKey={stepKey} />
                        <span className={cn("mb-2.5 whitespace-nowrap font-mono text-[12px]", tail ? "text-accent" : "text-subtle")}>
                          {tail
                            ? `↪ ${formatCell(byId.get(tail)?.val ?? "?")}${rowOf.get(tail) === r ? " (cycle)" : ""}`
                            : "null"}
                        </span>
                      </>
                    )}
                  </Fragment>
                );
              })}
            </div>
          );
        })}
      </div>
      {nullPointers.length > 0 && (
        <p className="flex flex-wrap gap-1.5 font-mono text-[11.5px] text-muted">
          {nullPointers.map((p) => (
            <span key={p} className="rounded-sm border border-dashed border-border px-1.5">
              {p} → null
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

function Link({ changed, glyph, stepKey }: { changed: boolean; glyph: string; stepKey: number }) {
  return (
    <motion.span
      key={changed ? `c-${stepKey}` : "l"}
      className={cn("mb-2.5 select-none px-0.5 text-[15px] leading-none", changed ? "font-bold text-accent" : "text-subtle")}
      initial={changed ? { scale: 1.6 } : false}
      animate={{ scale: 1 }}
      transition={{ duration: 0.3 }}
      aria-hidden
    >
      {glyph}
    </motion.span>
  );
}
