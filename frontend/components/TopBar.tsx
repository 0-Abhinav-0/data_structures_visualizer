"use client";

import { Loader2, Pencil, Play } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EXAMPLES } from "@/lib/examples.generated";
import { useTraceLab } from "@/lib/store";

export function TopBar() {
  const exampleId = useTraceLab((s) => s.exampleId);
  const loadExample = useTraceLab((s) => s.loadExample);
  const std = useTraceLab((s) => s.std);
  const setStd = useTraceLab((s) => s.setStd);
  const status = useTraceLab((s) => s.status);
  const trace = useTraceLab((s) => s.trace);
  const run = useTraceLab((s) => s.run);
  const edit = useTraceLab((s) => s.edit);

  const running = status === "running";
  const replaying = Boolean(trace?.steps.length);

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 sm:px-4">
      <div className="mr-2 flex items-center gap-2">
        <span className="h-2.5 w-2.5 rounded-[3px] bg-accent" aria-hidden />
        <span className="text-[14px] font-semibold tracking-tight">TraceLab</span>
      </div>

      <Select
        value={exampleId ?? ""}
        onValueChange={(id) => {
          const ex = EXAMPLES.find((e) => e.id === id);
          if (ex) loadExample(ex);
        }}
        disabled={running}
      >
        <SelectTrigger className="hidden w-60 sm:flex" aria-label="Load example">
          <SelectValue placeholder="Examples" />
        </SelectTrigger>
        <SelectContent>
          {EXAMPLES.map((ex) => (
            <SelectItem key={ex.id} value={ex.id}>
              {ex.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <div className="ml-auto flex items-center gap-2">
        <Select value="cpp" disabled>
          <SelectTrigger className="hidden w-20 sm:flex" aria-label="Language">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="cpp">C++</SelectItem>
          </SelectContent>
        </Select>
        <Select value={std} onValueChange={(v) => setStd(v as "c++17" | "c++20")} disabled={running || replaying}>
          <SelectTrigger className="w-24" aria-label="C++ standard">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="c++17">C++17</SelectItem>
            <SelectItem value="c++20">C++20</SelectItem>
          </SelectContent>
        </Select>

        {replaying && (
          <Button variant="ghost" onClick={edit} title="Leave replay and edit the code" aria-label="Edit">
            <Pencil />
            <span className="hidden sm:inline">Edit</span>
          </Button>
        )}
        <Button variant="primary" onClick={() => void run()} disabled={running} className="min-w-[84px]">
          {running ? <Loader2 className="animate-spin" /> : <Play />}
          {running ? "Tracing" : replaying ? "Re-run" : "Run"}
        </Button>
      </div>
    </header>
  );
}
