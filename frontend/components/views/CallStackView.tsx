"use client";

import { motion } from "framer-motion";
import { CornerDownLeft } from "lucide-react";
import { useEffect, useRef } from "react";

import { Panel } from "@/components/ui/panel";
import { useTraceLab } from "@/lib/store";
import { cn } from "@/lib/utils";
import { shortValue, signature, type CallStackModel, type FrameCard } from "@/lib/views";

const MAX_LOCALS = 6;

/**
 * Call stack: one card per live call, main at the top and the running call at
 * the bottom (accent border). A call slides in from below; a return slides the
 * card out and its value flies up into the caller's card (and lands on the
 * caller's line in the editor). Hover a card to highlight its line; click to
 * scroll the editor there.
 */
export function CallStackView({ model, stepKey }: { model: CallStackModel; stepKey: number }) {
  const listRef = useRef<HTMLOListElement>(null);
  const setHoverLine = useTraceLab((s) => s.setHoverLine);
  const requestFocusLine = useTraceLab((s) => s.requestFocusLine);
  const { cards, popped, hidden, depth } = model;
  const visiblePops = popped.filter((p) => p.wasVisible);
  const returned = [...popped].reverse().find((p) => p.hasReturn);

  // keep the running call in view
  useEffect(() => {
    const el = listRef.current?.lastElementChild as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest" });
  }, [stepKey]);

  // never leave a stale hover highlight behind
  useEffect(() => () => setHoverLine(null), [setHoverLine]);

  return (
    <Panel
      title="Call stack"
      meta={
        <span className="font-mono text-[11px] text-subtle">
          depth {depth}
          {hidden > 0 && <span title="hidden by the include filter or max depth"> · {hidden} not shown</span>}
        </span>
      }
      bodyClassName="p-2"
    >
      <ol ref={listRef} className="max-h-[44vh] space-y-1.5 overflow-y-auto p-1" aria-label="Call stack, outermost first">
        {cards.map((card) => (
          <FrameCardView
            key={card.frame.frame_id}
            card={card}
            stepKey={stepKey}
            returnChip={card.isTop && returned ? { fn: returned.fnName, value: returned.returnValue } : undefined}
            onHover={(on) => setHoverLine(on ? card.frame.line : null)}
            onFocus={() => requestFocusLine(card.frame.line)}
          />
        ))}
        {visiblePops.map((p) => (
          <motion.li
            key={`pop-${stepKey}-${p.frameId}`}
            className="flex items-center gap-2 rounded-md border border-dashed border-border px-2.5 py-1.5 font-mono text-[12px] text-muted"
            initial={{ y: 0, opacity: 0.9 }}
            animate={{ y: 14, opacity: 0 }}
            transition={{ duration: 0.5, ease: "easeIn" }}
            aria-hidden
          >
            <span className="truncate">{p.frame ? signature(p.frame) : `${p.fnName}()`}</span>
            <span className="ml-auto shrink-0">{p.hasReturn ? `returned ${shortValue(p.returnValue)}` : "returned"}</span>
          </motion.li>
        ))}
      </ol>
    </Panel>
  );
}

function FrameCardView({
  card,
  stepKey,
  returnChip,
  onHover,
  onFocus,
}: {
  card: FrameCard;
  stepKey: number;
  returnChip?: { fn: string; value: unknown };
  onHover: (on: boolean) => void;
  onFocus: () => void;
}) {
  const { frame, isTop, running, isNew, changed } = card;
  const status = running ? "running" : isTop ? "in hidden call" : "waiting";
  const locals = Object.entries(frame.locals);
  const shown = locals.slice(0, MAX_LOCALS);
  const changedArgs = Object.keys(frame.args).filter((k) => changed.has(k));

  return (
    <motion.li
      className="list-none"
      initial={isNew ? { y: 16, opacity: 0 } : false}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.3, ease: "easeOut" }}
    >
      <button
        type="button"
        onMouseEnter={() => onHover(true)}
        onMouseLeave={() => onHover(false)}
        onFocus={() => onHover(true)}
        onBlur={() => onHover(false)}
        onClick={onFocus}
        title={`${signature(frame)}: ${status} at line ${frame.line}. Click to show the line.`}
        className={cn(
          "relative w-full overflow-hidden rounded-md border px-2.5 py-1.5 text-left transition-colors",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
          isTop ? "border-accent/70 bg-raised" : "border-border bg-bg hover:border-subtle",
        )}
      >
        {isNew && (
          <motion.span
            key={`n-${stepKey}`}
            className="absolute inset-0 bg-accent"
            initial={{ opacity: 0.35 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.35 }}
            aria-hidden
          />
        )}
        <span className="relative flex items-baseline gap-2">
          <span className={cn("min-w-0 truncate font-mono text-[12.5px]", isTop ? "text-fg" : "text-fg/80")}>
            {frame.fn_name}
            <span className="text-muted">(</span>
            {Object.entries(frame.args).map(([k, v], i) => (
              <span key={k}>
                {i > 0 && <span className="text-muted">, </span>}
                <span className="text-muted">{k}=</span>
                <span className={cn(changedArgs.includes(k) && "rounded-sm bg-accent-soft text-accent")}>{shortValue(v)}</span>
              </span>
            ))}
            <span className="text-muted">)</span>
          </span>
          <span className={cn("ml-auto shrink-0 font-mono text-[11px]", running ? "text-accent" : isTop ? "text-muted" : "text-subtle")}>
            {status} · L{frame.line}
          </span>
        </span>
        {shown.length > 0 && (
          <span className="relative mt-1 flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[11.5px]">
            {shown.map(([k, v]) => (
              <span key={k} className={cn("text-muted", changed.has(k) && "rounded-sm bg-accent-soft px-0.5 text-accent")}>
                {k}=<span className={cn(changed.has(k) ? "text-accent" : "text-fg/80")}>{shortValue(v)}</span>
              </span>
            ))}
            {locals.length > MAX_LOCALS && <span className="text-subtle">+{locals.length - MAX_LOCALS}</span>}
          </span>
        )}
        {returnChip && (
          <motion.span
            key={`r-${stepKey}`}
            className="relative mt-1.5 inline-flex items-center gap-1 rounded-md border border-accent/50 bg-accent-soft px-1.5 py-0.5 font-mono text-[11.5px] text-accent"
            initial={{ y: 22, opacity: 0, scale: 0.9 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            transition={{ duration: 0.4, ease: "easeOut" }}
          >
            <CornerDownLeft className="h-3 w-3" aria-hidden />
            {returnChip.fn} returned {shortValue(returnChip.value, 24)}
          </motion.span>
        )}
      </button>
    </motion.li>
  );
}
