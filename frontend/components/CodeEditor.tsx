"use client";

import Editor, { type BeforeMount, type OnMount } from "@monaco-editor/react";
import { Lock } from "lucide-react";
import { useEffect, useRef } from "react";

import { useTraceLab } from "@/lib/store";

type MonacoEditor = Parameters<OnMount>[0];
type Monaco = Parameters<OnMount>[1];

const defineTheme: BeforeMount = (monaco) => {
  monaco.editor.defineTheme("tracelab-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "71717a", fontStyle: "italic" },
      { token: "keyword", foreground: "c4b5fd" },
      { token: "number", foreground: "e4e4e7" },
      { token: "string", foreground: "a1a1aa" },
      { token: "type", foreground: "d4d4d8" },
    ],
    colors: {
      "editor.background": "#09090b",
      "editor.foreground": "#e4e4e7",
      "editorLineNumber.foreground": "#52525b",
      "editorLineNumber.activeForeground": "#a1a1aa",
      "editor.selectionBackground": "#8b5cf633",
      "editor.inactiveSelectionBackground": "#8b5cf61f",
      "editorCursor.foreground": "#a78bfa",
      "editor.lineHighlightBackground": "#00000000",
      "editor.lineHighlightBorder": "#00000000",
      "editorIndentGuide.background1": "#1f1f23",
      "editorGutter.background": "#09090b",
      "editorWidget.background": "#111113",
      "editorWidget.border": "#27272a",
      "scrollbarSlider.background": "#27272a88",
      "scrollbarSlider.hoverBackground": "#3f3f46aa",
      // monochrome brackets (Monaco colours them per nesting level by default)
      "editorBracketHighlight.foreground1": "#a1a1aa",
      "editorBracketHighlight.foreground2": "#a1a1aa",
      "editorBracketHighlight.foreground3": "#a1a1aa",
      "editorBracketHighlight.foreground4": "#a1a1aa",
      "editorBracketHighlight.foreground5": "#a1a1aa",
      "editorBracketHighlight.foreground6": "#a1a1aa",
      "editorBracketMatch.background": "#8b5cf622",
      "editorBracketMatch.border": "#8b5cf666",
    },
  });
};

export function CodeEditor() {
  const source = useTraceLab((s) => s.source);
  const setSource = useTraceLab((s) => s.setSource);
  const trace = useTraceLab((s) => s.trace);
  const step = useTraceLab((s) => s.step);
  const error = useTraceLab((s) => s.error);
  const status = useTraceLab((s) => s.status);

  const editorRef = useRef<MonacoEditor | null>(null);
  const monacoRef = useRef<Monaco | null>(null);
  const decoRef = useRef<ReturnType<MonacoEditor["createDecorationsCollection"]> | null>(null);

  const replaying = Boolean(trace && trace.steps.length);
  const locked = replaying || status === "running";
  const current = replaying ? trace!.steps[step]?.line : undefined;
  const lastStep = replaying ? trace!.steps.length - 1 : -1;
  const errorLine = error?.line && (!replaying || step === lastStep) ? error.line : undefined;

  const onMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    decoRef.current = editor.createDecorationsCollection();
  };

  // current-line highlight + auto-scroll
  useEffect(() => {
    const editor = editorRef.current;
    const monaco = monacoRef.current;
    if (!editor || !monaco || !decoRef.current) return;
    const decos: Parameters<MonacoEditor["createDecorationsCollection"]>[0] = [];
    if (current) {
      decos!.push({
        range: new monaco.Range(current, 1, current, 1),
        options: { isWholeLine: true, className: "tl-line-current", glyphMarginClassName: "tl-glyph-current" },
      });
    }
    if (errorLine) {
      decos!.push({
        range: new monaco.Range(errorLine, 1, errorLine, 1),
        options: { isWholeLine: true, className: "tl-line-error", glyphMarginClassName: "tl-glyph-error" },
      });
    }
    decoRef.current.set(decos!);
    const target = current ?? errorLine;
    if (target) editor.revealLineInCenterIfOutsideViewport(target, 0 /* smooth */);
  }, [current, errorLine]);

  return (
    <div className="relative h-full min-h-[280px] overflow-hidden rounded-md border border-border bg-[#09090b]">
      {locked && (
        <div className="pointer-events-none absolute right-3 top-2 z-10 flex items-center gap-1 rounded-md border border-border bg-panel/90 px-1.5 py-0.5 text-[11px] text-muted">
          <Lock className="h-3 w-3" />
          {status === "running" ? "tracing" : "read-only during replay"}
        </div>
      )}
      <Editor
        height="100%"
        language="cpp"
        theme="tracelab-dark"
        value={source}
        onChange={(v) => !locked && setSource(v ?? "")}
        beforeMount={defineTheme}
        onMount={onMount}
        loading={<div className="p-4 font-mono text-[12px] text-subtle">loading editor…</div>}
        options={{
          readOnly: locked,
          domReadOnly: locked,
          minimap: { enabled: false },
          fontFamily: "var(--font-mono), ui-monospace, monospace",
          fontSize: 13,
          lineHeight: 20,
          glyphMargin: true,
          lineNumbersMinChars: 3,
          lineDecorationsWidth: 6,
          scrollBeyondLastLine: false,
          renderLineHighlight: "none",
          padding: { top: 12, bottom: 12 },
          automaticLayout: true,
          tabSize: 4,
          smoothScrolling: true,
          overviewRulerLanes: 0,
          hideCursorInOverviewRuler: true,
          scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
          fixedOverflowWidgets: true,
          // one accent colour only: no rainbow brackets
          bracketPairColorization: { enabled: false },
          guides: { bracketPairs: false, indentation: true },
        }}
      />
    </div>
  );
}
