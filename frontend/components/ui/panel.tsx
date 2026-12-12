import * as React from "react";

import { cn } from "@/lib/utils";

/** Titled section used by every panel in the visualization zone. */
export function Panel({
  title,
  meta,
  actions,
  className,
  bodyClassName,
  children,
}: {
  title: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("rounded-md border border-border bg-panel", className)}>
      <header className="flex h-9 items-center gap-2 border-b border-border px-3">
        <h3 className="text-[11px] font-medium uppercase tracking-wider text-muted">{title}</h3>
        {meta}
        <div className="ml-auto flex items-center gap-1">{actions}</div>
      </header>
      <div className={cn("p-3", bodyClassName)}>{children}</div>
    </section>
  );
}
