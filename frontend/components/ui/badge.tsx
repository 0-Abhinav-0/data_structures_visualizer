import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-md border px-1.5 py-px text-[11px] font-medium leading-4",
  {
    variants: {
      variant: {
        neutral: "border-border bg-raised text-muted",
        accent: "border-accent/30 bg-accent-soft text-accent",
        danger: "border-danger/30 bg-danger/10 text-danger",
        hit: "border-hit/30 bg-hit/10 text-hit",
      },
    },
    defaultVariants: { variant: "neutral" },
  },
);

export function Badge({
  className,
  variant,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
