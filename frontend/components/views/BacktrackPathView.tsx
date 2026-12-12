"use client";

import { motion } from "framer-motion";
import { Fragment } from "react";

import { Badge } from "@/components/ui/badge";
import { Panel } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { shortValue, type PathModel } from "@/lib/views";

const ACTION_LABEL: Record<PathModel["lastAction"], string | null> = {
  push: "push",
  pop: "pop",
  replace: "replace",
  none: null,
};

/**
 * Backtracking path: chips [a] → [b] → [c].
 *   path_push    → the new chip slides in from the right
 *   path_pop     → the removed chip flies out in red
 *   path_replace → the chip swaps in place (old value leaves, new one enters)
 */
export function BacktrackPathView({ model, name, stepKey }: { model: PathModel; name: string; stepKey: number }) {
  const action = ACTION_LABEL[model.lastAction];
  return (
    <Panel
      title="Backtracking path"
      meta={
        <>
          <span className="font-mono text-[11px] text-muted">{name}</span>
          {model.inScope && <span className="font-mono text-[11px] text-subtle">depth {model.depth}</span>}
          {action && (
            <Badge variant={model.lastAction === "pop" ? "danger" : "accent"} key={`a-${stepKey}`}>
              {action}
            </Badge>
          )}
        </>
      }
    >
      {!model.inScope ? (
        <p className="text-[12px] text-subtle">not found in scope at this step</p>
      ) : (
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2" aria-label={`path ${name}`}>
          {model.chips.length === 0 && model.popped.length === 0 && (
            <span className="font-mono text-[12px] text-subtle">empty path</span>
          )}
          {model.chips.map((chip, i) => (
            <Fragment key={i}>
              {i > 0 && <span className="select-none text-[12px] text-subtle">→</span>}
              <motion.span
                className={cn(
                  "relative inline-flex min-w-[34px] items-center justify-center overflow-hidden rounded-md border px-2.5 py-1 font-mono text-[13px]",
                  chip.replaced || chip.isNew ? "border-accent/70 bg-raised text-fg" : "border-border bg-bg text-fg/90",
                )}
                initial={chip.isNew ? { x: 14, opacity: 0 } : false}
                animate={{ x: 0, opacity: 1 }}
                transition={{ duration: 0.3, ease: "easeOut" }}
                title={`${name}[${i}] = ${shortValue(chip.value, 80)}${chip.replaced ? ` (was ${shortValue(chip.replaced.old, 40)})` : ""}`}
              >
                {chip.replaced && (
                  <motion.span
                    key={`old-${stepKey}`}
                    className="absolute inset-0 flex items-center justify-center text-muted line-through"
                    initial={{ y: 0, opacity: 1 }}
                    animate={{ y: -14, opacity: 0 }}
                    transition={{ duration: 0.35, ease: "easeIn" }}
                    aria-hidden
                  >
                    {shortValue(chip.replaced.old)}
                  </motion.span>
                )}
                <motion.span
                  key={chip.replaced ? `new-${stepKey}` : "v"}
                  initial={chip.replaced ? { y: 14, opacity: 0 } : false}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ duration: 0.35, ease: "easeOut", delay: chip.replaced ? 0.1 : 0 }}
                >
                  {shortValue(chip.value)}
                </motion.span>
              </motion.span>
            </Fragment>
          ))}
          {model.popped.map((v, k) => (
            <motion.span
              key={`pop-${stepKey}-${k}`}
              className="inline-flex min-w-[34px] items-center justify-center rounded-md border border-danger/60 bg-danger/15 px-2.5 py-1 font-mono text-[13px] text-danger"
              initial={{ x: 0, y: 0, opacity: 1 }}
              animate={{ x: 18, y: -10, opacity: 0.6 }}
              transition={{ duration: 0.5, ease: "easeOut" }}
              title={`${shortValue(v, 80)} popped`}
            >
              {shortValue(v)}
            </motion.span>
          ))}
        </div>
      )}
    </Panel>
  );
}
