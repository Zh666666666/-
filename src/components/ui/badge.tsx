import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.6875rem] font-medium leading-none tracking-[0.01em] transition-colors [&_svg]:size-3 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary text-primary-foreground",
        secondary: "border-transparent bg-sand-100 text-ink-800",
        destructive: "border-danger/15 bg-danger-soft text-red-800",
        outline: "border-[var(--hairline-strong)] bg-transparent text-ink-800",
        success: "border-success/15 bg-success-soft text-emerald-800",
        warning: "border-warning/15 bg-warning-soft text-amber-900",
        info: "border-info/15 bg-info-soft text-sky-800",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Badge({ className, variant, ...props }: React.ComponentProps<"div"> & VariantProps<typeof badgeVariants>) {
  return <div data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
