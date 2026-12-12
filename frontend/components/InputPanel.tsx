"use client";

import * as Collapsible from "@radix-ui/react-collapsible";
import { StructureType } from "@tracelab/types";
import { ChevronRight, Plus, Star, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { postValidateFast } from "@/lib/api";
import { STRUCTURE_OPTIONS, useTraceLab, type StructureRow } from "@/lib/store";
import { cn } from "@/lib/utils";

/** Debounced static validation → "detected:" suggestions and early errors. */
function useFastValidation() {
  const source = useTraceLab((s) => s.source);
  const structures = useTraceLab((s) => s.structures);
  const callStack = useTraceLab((s) => s.callStack);
  const backtrack = useTraceLab((s) => s.backtrack);
  const backtrackVar = useTraceLab((s) => s.backtrackVar);
  const buildRequest = useTraceLab((s) => s.buildRequest);
  const applyValidation = useTraceLab((s) => s.applyValidation);
  const key = JSON.stringify([source, structures.map((r) => [r.type, r.hint_variable, r.ordered]), callStack, backtrack, backtrackVar]);

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      const req = buildRequest();
      const res = await postValidateFast(
        { source: req.source, structures: req.structures.filter((s) => s.hint_variable), views: req.views },
        ctrl.signal,
      );
      if (res) applyValidation(res.suggestions, res.errors);
    }, 450);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

function Field({ label, hint, children }: { label: string; hint?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline gap-2">
        <span className="text-[12px] font-medium text-fg">{label}</span>
        {hint && <span className="text-[11px] text-subtle">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function FlagCheck({ label, checked, onChange, disabled }: { label: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-[12px] text-muted">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} disabled={disabled} />
      {label}
    </label>
  );
}

function StructureRowEditor({ row, index, disabled }: { row: StructureRow; index: number; disabled: boolean }) {
  const update = useTraceLab((s) => s.updateStructure);
  const remove = useTraceLab((s) => s.removeStructure);
  const setPrimary = useTraceLab((s) => s.setPrimary);
  const anyPrimary = useTraceLab((s) => s.structures.some((r) => r.primary));
  const isPrimary = row.primary || (!anyPrimary && index === 0);
  const detected = row.detected && row.hint_variable === row.detected;
  const t = row.type;

  return (
    <div className="rounded-md border border-border bg-bg/40 p-2">
      <div className="flex items-center gap-2">
        <Select value={t} onValueChange={(v) => update(row.id, { type: v as StructureType })} disabled={disabled}>
          <SelectTrigger className="w-36 shrink-0" aria-label="Structure type">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STRUCTURE_OPTIONS.map((o) => (
              <SelectItem key={o.type} value={o.type}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative min-w-0 flex-1">
          <Input
            value={row.hint_variable}
            onChange={(e) => update(row.id, { hint_variable: e.target.value })}
            placeholder={t === StructureType.RECURSION_TREE ? "function name" : "variable name"}
            spellCheck={false}
            className={cn("font-mono", detected && "pr-24")}
            disabled={disabled}
            aria-label="Hint variable"
          />
          {detected && (
            <Badge variant="accent" className="absolute right-1.5 top-1/2 -translate-y-1/2">
              detected: {row.detected}
            </Badge>
          )}
        </div>
        <Button
          variant="ghost"
          size="iconSm"
          onClick={() => setPrimary(row.id)}
          title={isPrimary ? "Primary (large panel)" : "Make primary"}
          disabled={disabled}
          aria-pressed={isPrimary}
        >
          <Star className={cn(isPrimary && "fill-accent text-accent")} />
        </Button>
        <Button variant="ghost" size="iconSm" onClick={() => remove(row.id)} title="Remove" disabled={disabled}>
          <X />
        </Button>
      </div>

      {(t === StructureType.HASH_MAP || t === StructureType.HASH_SET || t === StructureType.QUEUE ||
        t === StructureType.STRING || t === StructureType.ARRAY_2D || t === StructureType.DP_1D || t === StructureType.DP_2D ||
        t === StructureType.LINKED_LIST || t === StructureType.GRAPH) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 pl-0.5">
          {(t === StructureType.HASH_MAP || t === StructureType.HASH_SET) && (
            <FlagCheck label="ordered (std::map / std::set)" checked={Boolean(row.ordered)} onChange={(v) => update(row.id, { ordered: v || undefined })} disabled={disabled} />
          )}
          {t === StructureType.QUEUE && (
            <>
              <FlagCheck label="deque" checked={Boolean(row.deque)} onChange={(v) => update(row.id, { deque: v || undefined })} disabled={disabled} />
              <FlagCheck label="circular" checked={Boolean(row.circular)} onChange={(v) => update(row.id, { circular: v || undefined })} disabled={disabled} />
            </>
          )}
          {t === StructureType.STRING && (
            <FlagCheck label="chars only" checked={Boolean(row.chars_only)} onChange={(v) => update(row.id, { chars_only: v || undefined })} disabled={disabled} />
          )}
          {t === StructureType.LINKED_LIST && (
            <FlagCheck label="doubly linked (prev pointers)" checked={Boolean(row.doubly)} onChange={(v) => update(row.id, { doubly: v || undefined })} disabled={disabled} />
          )}
          {t === StructureType.GRAPH && (
            <div className="flex items-center gap-2 text-[12px] text-muted">
              overlay
              <Select
                value={row.overlay ?? "none"}
                onValueChange={(v) => update(row.id, { overlay: v === "none" ? undefined : (v as StructureRow["overlay"]) })}
                disabled={disabled}
              >
                <SelectTrigger className="h-7 w-28" aria-label="Graph overlay">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["none", "visited", "distance", "parent", "indegree"].map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {t === StructureType.ARRAY_2D && (
            <div className="flex items-center gap-2 text-[12px] text-muted">
              overlay
              <Select
                value={row.overlay ?? "none"}
                onValueChange={(v) => update(row.id, { overlay: v === "none" ? undefined : (v as StructureRow["overlay"]) })}
                disabled={disabled}
              >
                <SelectTrigger className="h-7 w-28" aria-label="Overlay">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["none", "visited", "window", "distance", "parent", "indegree"].map((o) => (
                    <SelectItem key={o} value={o}>
                      {o}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {(t === StructureType.DP_1D || t === StructureType.DP_2D) && (
            <div className="flex items-center gap-2 text-[12px] text-muted">
              mode
              <Select value={row.mode ?? "memo"} onValueChange={(v) => update(row.id, { mode: v as "memo" | "tab" })} disabled={disabled}>
                <SelectTrigger className="h-7 w-36" aria-label="DP mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="memo">memo (top-down)</SelectItem>
                  <SelectItem value="tab">tab (bottom-up)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Name chips with an inline input (Enter, comma or space adds; Backspace removes the last). */
function ChipsInput({
  values,
  onAdd,
  onRemove,
  placeholder,
  label,
  disabled,
}: {
  values: string[];
  onAdd: (v: string) => void;
  onRemove: (v: string) => void;
  placeholder: string;
  label: string;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState("");
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-1.5 rounded-md border border-border bg-bg px-1.5 py-1">
      {values.map((w) => (
        <span key={w} className="inline-flex items-center gap-1 rounded-[4px] bg-raised px-1.5 py-0.5 font-mono text-[12px]">
          {w}
          {!disabled && (
            <button onClick={() => onRemove(w)} className="text-subtle hover:text-fg" aria-label={`Remove ${w}`}>
              <X className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
      <input
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if ((e.key === "Enter" || e.key === "," || e.key === " ") && draft.trim()) {
            e.preventDefault();
            onAdd(draft);
            setDraft("");
          } else if (e.key === "Backspace" && !draft && values.length) {
            onRemove(values[values.length - 1]);
          }
        }}
        onBlur={() => {
          if (draft.trim()) {
            onAdd(draft);
            setDraft("");
          }
        }}
        placeholder={values.length ? "" : placeholder}
        className="h-6 min-w-[8ch] flex-1 bg-transparent px-1 font-mono text-[12px] outline-none placeholder:text-subtle"
        aria-label={label}
      />
    </div>
  );
}

function WatchChips({ disabled }: { disabled: boolean }) {
  const watch = useTraceLab((s) => s.watch);
  const addWatch = useTraceLab((s) => s.addWatch);
  const removeWatch = useTraceLab((s) => s.removeWatch);
  return (
    <ChipsInput values={watch} onAdd={addWatch} onRemove={removeWatch} placeholder="variable, Enter to add" label="Add watch variable" disabled={disabled} />
  );
}

export function InputPanel() {
  useFastValidation();
  const [open, setOpen] = useState(true);
  const [advanced, setAdvanced] = useState(false);
  const s = useTraceLab();
  const replaying = Boolean(s.trace?.steps.length);
  const disabled = s.status === "running" || replaying;

  // Give the code editor room during replay; reopen when editing again.
  useEffect(() => {
    setOpen(!replaying);
  }, [replaying]);

  const summary = useMemo(() => {
    const parts = s.structures.filter((r) => r.hint_variable).map((r) => `${r.hint_variable}: ${r.type}`);
    if (s.callStack) parts.push(s.callStackInclude.length ? `call stack (${s.callStackInclude.join(", ")})` : "call stack");
    if (s.backtrack) parts.push("backtrack path");
    return parts.join(" · ") || "no structures selected";
  }, [s.structures, s.callStack, s.callStackInclude, s.backtrack]);

  return (
    <Collapsible.Root open={open} onOpenChange={setOpen} className="shrink-0 rounded-md border border-border bg-panel">
      <Collapsible.Trigger className="flex h-9 w-full items-center gap-2 px-3 text-left">
        <ChevronRight className={cn("h-3.5 w-3.5 text-subtle transition-transform", open && "rotate-90")} />
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted">Input</span>
        {!open && <span className="truncate font-mono text-[11px] text-subtle">{summary}</span>}
      </Collapsible.Trigger>
      <Collapsible.Content className="max-h-[46vh] space-y-4 overflow-y-auto border-t border-border px-3 pb-3 pt-3">
        <Field label="stdin">
          <Textarea rows={2} value={s.stdin} onChange={(e) => s.setStdin(e.target.value)} disabled={disabled} placeholder="program input" spellCheck={false} />
        </Field>

        <Field label="Structures" hint="what to visualize, and as what">
          <div className="space-y-2">
            {s.structures.map((row, i) => (
              <StructureRowEditor key={row.id} row={row} index={i} disabled={disabled} />
            ))}
            <Select value="" onValueChange={(v) => s.addStructure(v as StructureType)} disabled={disabled}>
              <SelectTrigger className="w-44 border-dashed text-muted" aria-label="Add structure">
                <span className="flex items-center gap-1.5">
                  <Plus className="h-3.5 w-3.5" /> Add structure
                </span>
              </SelectTrigger>
              <SelectContent>
                {STRUCTURE_OPTIONS.map((o) => (
                  <SelectItem key={o.type} value={o.type}>
                    {o.label}
                    {s.suggestions[o.type] ? `  ·  ${s.suggestions[o.type]}` : ""}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </Field>

        {s.staticErrors.length > 0 && (
          <ul role="status" className="space-y-1 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2 text-[12px] text-danger">
            {s.staticErrors.map((e, i) => (
              <li key={i}>
                {e.line ? <span className="font-mono">L{e.line} </span> : null}
                {e.message}
              </li>
            ))}
          </ul>
        )}

        <Field label="Views" hint="runtime panels">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <FlagCheck label="Call stack" checked={s.callStack} onChange={s.setCallStack} disabled={disabled} />
            <FlagCheck label="Backtracking path" checked={s.backtrack} onChange={s.setBacktrack} disabled={disabled} />
            {s.backtrack && (
              <Input
                value={s.backtrackVar}
                onChange={(e) => s.setBacktrackVar(e.target.value)}
                placeholder="path variable"
                className="h-7 w-36 font-mono"
                disabled={disabled}
                spellCheck={false}
                aria-label="Backtracking path variable"
              />
            )}
          </div>
          {s.callStack && (
            <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-md border border-border bg-bg/40 p-2">
              <div className="min-w-0 space-y-1">
                <span className="text-[11px] text-muted">only these functions (empty = all)</span>
                <ChipsInput
                  values={s.callStackInclude}
                  onAdd={s.addCallStackInclude}
                  onRemove={s.removeCallStackInclude}
                  placeholder="e.g. solve, Enter to add"
                  label="Call stack: only these functions"
                  disabled={disabled}
                />
              </div>
              <label className="space-y-1">
                <span className="block text-[11px] text-muted">max depth</span>
                <Input
                  type="number"
                  min={1}
                  max={200}
                  value={s.callStackMaxDepth}
                  onChange={(e) => s.setCallStackMaxDepth(Number(e.target.value))}
                  className="h-8 w-20 font-mono"
                  disabled={disabled}
                  aria-label="Call stack max depth"
                />
              </label>
            </div>
          )}
        </Field>

        <Field label="Watch" hint="extra variables to snapshot">
          <WatchChips disabled={disabled} />
        </Field>

        <Collapsible.Root open={advanced} onOpenChange={setAdvanced}>
          <Collapsible.Trigger className="flex items-center gap-1.5 text-[12px] text-muted hover:text-fg">
            <ChevronRight className={cn("h-3.5 w-3.5 transition-transform", advanced && "rotate-90")} />
            Advanced
          </Collapsible.Trigger>
          <Collapsible.Content className="mt-3 space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  ["time_ms", "time (ms)", 100, 10000],
                  ["memory_mb", "memory (MB)", 16, 1024],
                  ["max_steps", "max steps", 1, 20000],
                ] as const
              ).map(([k, label, min, max]) => (
                <Field key={k} label={label}>
                  <Input
                    type="number"
                    min={min}
                    max={max}
                    value={s.limits[k]}
                    onChange={(e) => s.setLimits({ [k]: Math.max(min, Math.min(max, Number(e.target.value) || min)) })}
                    className="font-mono"
                    disabled={disabled}
                  />
                </Field>
              ))}
            </div>
            <Field label="Expected output" hint="compared with the real program output">
              <Textarea rows={2} value={s.expectedOutput} onChange={(e) => s.setExpectedOutput(e.target.value)} spellCheck={false} />
            </Field>
          </Collapsible.Content>
        </Collapsible.Root>
      </Collapsible.Content>
    </Collapsible.Root>
  );
}
