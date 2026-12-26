import * as React from "react";

import { cn } from "@/lib/utils";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex min-h-28 w-full rounded-xl border border-input bg-surface px-3.5 py-2.5 text-[0.9375rem] leading-6 text-ink-900",
        "shadow-e1 transition-[border-color,box-shadow] duration-200",
        "placeholder:text-[var(--subtle-foreground)] hover:border-sage-500/50",
        "focus:border-ring focus:ring-3 focus:ring-ring/20 focus:outline-none",
        "focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 md:min-h-24 md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
