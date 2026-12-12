"use client";

import { MotionConfig } from "framer-motion";
import { useCallback, useEffect, useRef, useState } from "react";

import { CodeEditor } from "@/components/CodeEditor";
import { InputPanel } from "@/components/InputPanel";
import { Visualization } from "@/components/Visualization";
import { cn } from "@/lib/utils";

const SPLIT_KEY = "tracelab.splitPct";
const DEFAULT_PCT = 42;
const MIN_PCT = 25;
const MAX_PCT = 72;

const clamp = (n: number) => Math.max(MIN_PCT, Math.min(MAX_PCT, n));

/**
 * Code | Visualization with a draggable divider (desktop). The width is kept
 * per browser. Drag, use ←/→ on the focused divider, or double-click to reset.
 */
export function Workspace() {
  const mainRef = useRef<HTMLElement>(null);
  const [pct, setPct] = useState(DEFAULT_PCT);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    try {
      const saved = Number(localStorage.getItem(SPLIT_KEY));
      if (saved) setPct(clamp(saved));
    } catch {
      /* storage unavailable: keep default */
    }
  }, []);

  const save = useCallback((n: number) => {
    try {
      localStorage.setItem(SPLIT_KEY, String(Math.round(n * 10) / 10));
    } catch {
      /* ignore */
    }
  }, []);

  const fromPointer = (clientX: number) => {
    const r = mainRef.current?.getBoundingClientRect();
    if (!r || r.width === 0) return pct;
    return clamp(((clientX - r.left) / r.width) * 100);
  };

  return (
    <main
      ref={mainRef}
      style={{ ["--tl-left" as string]: `${pct}%` }}
      className={cn(
        "grid flex-1 grid-cols-[minmax(0,1fr)] gap-3 p-3",
        "lg:min-h-0 lg:grid-cols-[var(--tl-left)_12px_minmax(0,1fr)] lg:gap-x-0 lg:overflow-hidden",
        dragging && "select-none",
      )}
    >
      {/* On short windows this column scrolls inside itself instead of spilling over the player */}
      <section className="flex min-h-0 min-w-0 flex-col gap-3 lg:overflow-y-auto" aria-label="Code">
        <InputPanel />
        <div className="min-h-[320px] flex-1 lg:min-h-[240px]">
          <CodeEditor />
        </div>
      </section>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize code and visualization"
        aria-valuemin={MIN_PCT}
        aria-valuemax={MAX_PCT}
        aria-valuenow={Math.round(pct)}
        tabIndex={0}
        title="Drag to resize · double-click to reset"
        className="group relative hidden cursor-col-resize touch-none outline-none lg:block"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDragging(true);
        }}
        onPointerMove={(e) => {
          if (dragging) setPct(fromPointer(e.clientX));
        }}
        onPointerUp={(e) => {
          e.currentTarget.releasePointerCapture(e.pointerId);
          setDragging(false);
          save(pct);
        }}
        onDoubleClick={() => {
          setPct(DEFAULT_PCT);
          save(DEFAULT_PCT);
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 5 : 2;
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            const n = clamp(pct + (e.key === "ArrowLeft" ? -step : step));
            setPct(n);
            save(n);
          }
        }}
      >
        <span
          className={cn(
            "absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-border transition-colors",
            "group-hover:w-0.5 group-hover:bg-accent/70 group-focus-visible:w-0.5 group-focus-visible:bg-accent",
            dragging && "w-0.5 bg-accent",
          )}
        />
      </div>

      <section className="min-h-0 min-w-0 overflow-y-auto" aria-label="Visualization">
        {/* honour the OS "reduce motion" setting for every animation */}
        <MotionConfig reducedMotion="user">
          <Visualization />
        </MotionConfig>
      </section>
    </main>
  );
}
